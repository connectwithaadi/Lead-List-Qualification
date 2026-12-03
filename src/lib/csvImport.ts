import { parse } from "csv-parse";
import { Readable } from "stream";
import { prisma } from "./prisma";

const IMPORT_BATCH_SIZE = 500;

// Normalizes common header variants so the importer is resilient to slightly
// different column names across uploaded CSVs. Candidates are matched
// case-insensitively against the real export headers (e.g. "Email",
// "Organization", "Company Employee Count", "Company Website", ...).
function pickField(row: Record<string, string>, candidates: string[]): string | undefined {
  const keys = Object.keys(row);
  for (const cand of candidates) {
    const key = keys.find((k) => k.trim().toLowerCase() === cand);
    if (key && row[key]?.trim()) return row[key].trim();
  }
  return undefined;
}

/** Pulls a bare hostname out of a company website URL, e.g. "http://www.acme.com" -> "acme.com". */
function extractDomain(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const withProtocol = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    const host = new URL(withProtocol).hostname.toLowerCase();
    return host.startsWith("www.") ? host.slice(4) : host;
  } catch {
    return undefined;
  }
}

/**
 * Streams a CSV buffer into the Lead table in fixed-size batches, so a
 * multi-thousand-row file never needs to be held fully in memory or inserted
 * row-by-row. Rows that fail to parse are counted but don't stop the import.
 */
export async function importLeadsCsv(
  campaignId: string,
  csvBuffer: Buffer
): Promise<{ imported: number; parseErrors: number }> {
  const parser = Readable.from(csvBuffer).pipe(
    parse({ columns: true, skip_empty_lines: true, trim: true, relax_column_count: true, bom: true })
  );

  let batch: any[] = [];
  let imported = 0;
  let parseErrors = 0;
  let batchIndex = 0;

  async function flush() {
    if (batch.length === 0) return;
    await prisma.lead.createMany({ data: batch });
    imported += batch.length;
    batch = [];
    batchIndex += 1;
  }

  for await (const record of parser as AsyncIterable<Record<string, string>>) {
    try {
      const email = pickField(record, ["email", "email address", "work email"]);
      const firstName = pickField(record, ["first name", "firstname", "first_name"]);
      const lastName = pickField(record, ["last name", "lastname", "last_name"]);
      // "Organization" is the lead's employer in this export; "Company Name" is
      // the enriched/canonical company record — prefer Company Name when present.
      const company = pickField(record, ["company name", "company", "organization"]);
      const title = pickField(record, ["title", "job title", "job_title", "role"]);
      const employeeCount = pickField(record, ["company employee count", "company size", "employee count"]);
      const industry = pickField(record, ["company industry", "industry"]);
      const companyDescription = pickField(record, ["company description", "description"]);
      const companyWebsite = pickField(record, ["company website", "website", "domain"]);
      const location = pickField(record, ["company location", "location", "city", "country"]);

      batch.push({
        campaignId,
        batchIndex,
        rawEmail: email ?? null,
        rawFirstName: firstName ?? null,
        rawLastName: lastName ?? null,
        rawCompany: company ?? null,
        rawTitle: title ?? null,
        rawEmployeeCount: employeeCount ?? null,
        rawIndustry: industry ?? null,
        rawCompanyDescription: companyDescription ?? null,
        rawCompanyDomain: extractDomain(companyWebsite) ?? null,
        rawLocation: location ?? null,
        rawExtra: record,
      });

      if (batch.length >= IMPORT_BATCH_SIZE) {
        await flush();
      }
    } catch (err: any) {
      parseErrors += 1;
      // Record and continue — a single bad row never aborts the import.
      await prisma.lead
        .create({
          data: { campaignId, batchIndex, importError: String(err?.message ?? err) },
        })
        .catch(() => {});
    }
  }
  await flush();

  return { imported, parseErrors };
}
