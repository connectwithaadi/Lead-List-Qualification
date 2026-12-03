
// Groq (OpenAI-compatible) chat completions client.
// Includes rate-limit handling, retries and controlled batching.

const GROQ_API_URL =
  "https://api.groq.com/openai/v1/chat/completions";

const MODEL =
  process.env.GROQ_MODEL || "llama-3.3-70b-versatile";

const MAX_RETRIES = 5;
const BASE_DELAY_MS = 2000;
const MAX_DELAY_MS = 30000;
const REQUEST_DELAY_MS = 1500;
const MAX_CLASSIFICATION_ATTEMPTS = 3;

const sleep = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

function getRetryDelay(
  response: Response,
  responseBody: string,
  attempt: number
): number {
  const retryAfter = response.headers.get("retry-after");

  if (retryAfter) {
    const seconds = Number(retryAfter);

    if (Number.isFinite(seconds)) {
      return Math.min(
        Math.max(seconds * 1000, 1000),
        MAX_DELAY_MS
      );
    }

    const retryDate = Date.parse(retryAfter);

    if (!Number.isNaN(retryDate)) {
      return Math.min(
        Math.max(retryDate - Date.now(), 1000),
        MAX_DELAY_MS
      );
    }
  }

  const retryMatch = responseBody.match(
    /try again in\s+([\d.]+)\s*(ms|s|seconds?)/i
  );

  if (retryMatch) {
    const value = Number(retryMatch[1]);
    const unit = retryMatch[2].toLowerCase();

    const delay =
      unit === "ms" ? value : value * 1000;

    return Math.min(
      Math.max(delay + 500, 1000),
      MAX_DELAY_MS
    );
  }

  return Math.min(
    BASE_DELAY_MS * Math.pow(2, attempt),
    MAX_DELAY_MS
  );
}

async function groqChat(
  system: string,
  user: string,
  maxTokens = 2048
): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY;

  if (!apiKey) {
    throw new Error("GROQ_API_KEY is not set");
  }

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    let res: Response;

    try {
      res = await fetch(GROQ_API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: MODEL,
          temperature: 0,
          max_tokens: maxTokens,
          response_format: {
            type: "json_object",
          },
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        }),
      });
    } catch (error) {
      if (attempt === MAX_RETRIES) {
        throw error;
      }

      const delay = Math.min(
        BASE_DELAY_MS * Math.pow(2, attempt),
        MAX_DELAY_MS
      );

      console.warn(
        `[Groq] Network error. Retry ${attempt + 1}/${MAX_RETRIES} in ${delay}ms`
      );

      await sleep(delay);
      continue;
    }

    if (!res.ok) {
      const body = await res.text().catch(() => "");

      const retryable =
        res.status === 429 || res.status >= 500;

      if (!retryable || attempt === MAX_RETRIES) {
        throw new Error(
          `Groq API error ${res.status}: ${body}`
        );
      }

      const delay = getRetryDelay(
        res,
        body,
        attempt
      );

      console.warn(
        `[Groq] HTTP ${res.status}. Retry ${attempt + 1}/${MAX_RETRIES} in ${delay}ms`
      );

      await sleep(delay);
      continue;
    }

    const data = await res.json();
    const text =
      data?.choices?.[0]?.message?.content;

    if (typeof text !== "string") {
      throw new Error(
        "Unexpected Groq response shape"
      );
    }

    return text;
  }

  throw new Error("Groq API retries exhausted");
}

function parseJsonLoose(text: string): any {
  const cleaned = text
    .replace(/```json|```/g, "")
    .trim();

  return JSON.parse(cleaned);
}

// ---------- Prompt generation from the ICP ----------

export async function generateFitPrompts(
  icpText: string
): Promise<{
  companyFitPrompt: string;
  titleFitPrompt: string;
}> {
  const system = `You write evaluation instructions for a B2B lead-qualification system.

Given an Ideal Customer Profile (ICP) document, produce two separate prompts:

1. companyFitPrompt:
Instructions to evaluate whether a COMPANY matches the ICP.
Include target industries, employee ranges, locations and disqualifying signals.

2. titleFitPrompt:
Instructions to evaluate whether a PERSON'S JOB TITLE matches the buyer titles and decision-makers described in the ICP.
Include primary and secondary buyer titles and reasonable equivalent titles.

Respond ONLY with a JSON object:
{
  "companyFitPrompt": "...",
  "titleFitPrompt": "..."
}`;

  const text = await groqChat(
    system,
    `ICP document:\n\n${icpText}`,
    2048
  );

  const parsed = parseJsonLoose(text);

  if (
    typeof parsed.companyFitPrompt !== "string" ||
    typeof parsed.titleFitPrompt !== "string"
  ) {
    throw new Error(
      "Groq returned invalid fit prompts"
    );
  }

  return {
    companyFitPrompt: parsed.companyFitPrompt,
    titleFitPrompt: parsed.titleFitPrompt,
  };
}

// ---------- Batched company-fit / title-fit classification ----------

export interface CompanyFitInput {
  id: string;
  company: string;
  industry?: string;
  employeeCount?: string;
  location?: string;
  description?: string;
}

export interface TitleFitInput {
  id: string;
  title: string;
}

export type FitVerdict = "fit" | "no_fit";

async function classifyBatch<T extends { id: string }>(
  prompt: string,
  items: T[],
  describeItem: (item: T) => string
): Promise<Map<string, FitVerdict>> {
  if (items.length === 0) {
    return new Map();
  }

  const system = `${prompt}

Evaluate every supplied record independently.

Respond ONLY with a JSON object:
{
  "results": [
    {"id": "record-id", "verdict": "fit"},
    {"id": "record-id", "verdict": "no_fit"}
  ]
}

Every input ID must appear exactly once.
Verdict must be either "fit" or "no_fit".
Do not skip any record.`;

  const result = new Map<string, FitVerdict>();

  let pendingItems = [...items];

  // Retry only records that Groq did not classify.
  for (
    let attempt = 1;
    attempt <= MAX_CLASSIFICATION_ATTEMPTS;
    attempt++
  ) {
    if (pendingItems.length === 0) {
      break;
    }

    const expectedIds = new Set(
      pendingItems.map((item) => item.id)
    );

    const list = pendingItems
      .map(
        (item) =>
          `id=${item.id}: ${describeItem(item)}`
      )
      .join("\n");

    console.log(
      `[Groq] Classification attempt ${attempt}/${MAX_CLASSIFICATION_ATTEMPTS}: ${pendingItems.length} records`
    );

    const text = await groqChat(
      system,
      list,
      1024
    );

    let parsed: any;

    try {
      parsed = parseJsonLoose(text);
    } catch {
      throw new Error(
        "Groq returned invalid JSON during classification"
      );
    }

    if (!Array.isArray(parsed?.results)) {
      throw new Error(
        "Invalid classification response: results array missing"
      );
    }

    for (const row of parsed.results) {
      if (
        !row ||
        typeof row.id !== "string" ||
        !expectedIds.has(row.id) ||
        (row.verdict !== "fit" &&
          row.verdict !== "no_fit")
      ) {
        throw new Error(
          "Invalid classification result returned by Groq"
        );
      }

      if (result.has(row.id)) {
        throw new Error(
          `Duplicate classification returned for ID: ${row.id}`
        );
      }

      result.set(row.id, row.verdict);
    }

    pendingItems = pendingItems.filter(
      (item) => !result.has(item.id)
    );

    if (pendingItems.length > 0) {
      console.warn(
        `[Groq] ${pendingItems.length} records missing. Retrying only missing IDs:`,
        pendingItems.map((item) => item.id)
      );

      if (attempt < MAX_CLASSIFICATION_ATTEMPTS) {
        await sleep(2000);
      }
    }
  }

  if (pendingItems.length > 0) {
    const missingIds = pendingItems.map(
      (item) => item.id
    );

    throw new Error(
      `Classification incomplete after ${MAX_CLASSIFICATION_ATTEMPTS} attempts. Missing IDs: ${missingIds.join(", ")}`
    );
  }

  console.log(
    `[Groq] Successfully classified ${result.size} records`
  );

  return result;
}

// ---------- Controlled batch configuration ----------

export const LLM_BATCH_SIZE = 3;

export const LLM_REQUEST_DELAY_MS = REQUEST_DELAY_MS;

export async function classifyCompanyBatch(
  prompt: string,
  leads: CompanyFitInput[]
): Promise<Map<string, FitVerdict>> {
  const result = await classifyBatch(
    prompt,
    leads,
    (lead) => {
      const bits = [
        `company="${lead.company}"`,
      ];

      if (lead.industry) {
        bits.push(`industry="${lead.industry}"`);
      }

      if (lead.employeeCount) {
        bits.push(
          `employees="${lead.employeeCount}"`
        );
      }

      if (lead.location) {
        bits.push(
          `location="${lead.location}"`
        );
      }

      if (lead.description) {
        bits.push(
          `description="${lead.description.slice(0, 200)}"`
        );
      }

      return bits.join(", ");
    }
  );

  await sleep(REQUEST_DELAY_MS);

  return result;
}

export async function classifyTitleBatch(
  prompt: string,
  leads: TitleFitInput[]
): Promise<Map<string, FitVerdict>> {
  const result = await classifyBatch(
    prompt,
    leads,
    (lead) => `title="${lead.title}"`
  );

  await sleep(REQUEST_DELAY_MS);

  return result;
}
