# Roister — AI-Powered Lead List Qualification

Roister is a full-stack lead qualification application that turns an ICP (Ideal Customer Profile) document and a leads CSV into a reviewed, exportable list of qualified prospects.

It combines **LLM-based company and title-fit classification** with **deterministic data-quality checks**. The goal is to reduce manual screening while keeping validation rules explicit and auditable.

> **Live application:** https://roister-ygh3.onrender.com  
> **Repository:** https://github.com/connectwithaadi/Lead-List-Qualification

---

## Product walkthrough

The application is organized around campaigns:

1. Create a campaign.
2. Upload the ICP PDF and leads CSV.
3. Review the generated company-fit and title-fit prompts.
4. Run the qualification pipeline.
5. Inspect campaign statistics and lead-level outcomes.
6. Export the final qualified leads as CSV.

### Screenshots

Add current screenshots to `docs/screenshots/` and update the paths below.

| Campaign list | Campaign overview |
|---|---|
| `docs/screenshots/campaigns.png` | `docs/screenshots/campaign-overview.png` |

---

## Key capabilities

- **Campaign management** — create and manage independent qualification campaigns.
- **ICP document extraction** — extract text from an uploaded PDF and use it to derive evaluation criteria.
- **CSV ingestion** — parse lead data and map source columns to the application's lead model.
- **Prompt generation** — create separate prompts for company fit and job-title fit.
- **AI classification** — ask an LLM to classify leads against the ICP using structured JSON responses.
- **Deterministic validation** — validate email addresses, detect duplicate emails, check personal email/domain conditions, and normalize names.
- **Processing visibility** — show campaign status and qualification/drop statistics.
- **CSV export** — export the final qualified lead list.

---

## Architecture

Roister is implemented as a **single Next.js application**. The React UI and server-side API routes are deployed together.

```mermaid
flowchart TD
    U[User] --> UI[Next.js / React UI]
    UI <--> API[Next.js API Routes]

    API --> PDF[ICP PDF Extraction]
    API --> CSV[CSV Import and Export]
    API --> PIPE[Qualification Pipeline]

    PIPE --> PRE[Preprocessing and Data Checks]
    PRE --> PROMPT[ICP-Based Prompt Generation]
    PROMPT --> CF[Company Fit Classification]
    CF --> TF[Title Fit Classification]
    TF --> POST[Deterministic Post-Fit Validation]
    POST --> FINAL[Final Qualification]

    PIPE <--> ORM[Prisma ORM]
    API <--> ORM
    ORM <--> DB[(Neon PostgreSQL)]

    PROMPT <--> GROQ[Groq API]
    CF <--> GROQ
    TF <--> GROQ

    FINAL --> DB
    DB --> EXP[Qualified CSV Export]
```

### Main components

| Component | Responsibility |
|---|---|
| Next.js App Router | UI and server-side API endpoints |
| API routes | Campaign operations, uploads, processing, and export |
| Qualification pipeline | Orchestrates the processing stages |
| Groq API | ICP prompt generation and LLM classification |
| Prisma ORM | Database access and persistence |
| Neon PostgreSQL | Campaign, lead, and processing-job storage |
| Render | Public application hosting |

### Data model

The core database entities are:

- **Campaign** — campaign identity, uploaded ICP information, status, and aggregate statistics.
- **Lead** — imported lead fields, normalized values, fit decisions, qualification status, and drop details.
- **ProcessingJob** — processing stage, job status, and recovery/error metadata.

The Prisma schema in `prisma/schema.prisma` is the source of truth for the complete model and relationships.

---

## Qualification workflow

```mermaid
flowchart TD
    A[Create Campaign] --> B[Upload ICP PDF]
    A --> C[Upload Leads CSV]

    B --> D[Extract ICP Text]
    D --> E[Generate Company-Fit Prompt]
    D --> F[Generate Title-Fit Prompt]

    C --> G[Parse and Store Leads]
    G --> H[Preprocessing]
    H --> I[Missing / Malformed Email Checks]
    I --> J[Duplicate Email Checks]

    E --> K[Company-Fit Classification]
    F --> L[Title-Fit Classification]
    J --> K
    K --> L

    L --> M[Post-Fit Validation]
    M --> N[Personal Email / Domain / Name Checks]
    N --> O[Final Qualification]
    O --> P[CSV Export]
```

### Processing stages

1. **Import:** parse the CSV, map source columns, and persist lead records.
2. **Preprocessing:** normalize available values and identify missing, malformed, or duplicate emails.
3. **Prompt generation:** derive separate company-fit and title-fit instructions from the extracted ICP text.
4. **Company fit:** classify whether the lead's company matches the ICP.
5. **Title fit:** classify whether the lead's job title matches the ICP.
6. **Post-fit validation:** apply deterministic checks such as personal-email handling, company-domain matching, and name cleaning.
7. **Finalization:** calculate and persist the final qualification outcome and campaign statistics.
8. **Export:** return qualified leads in CSV format.

The LLM supplies fit judgments; deterministic application logic handles data checks and final rule enforcement. This separation makes the qualification process easier to reason about than relying on an LLM for every decision.

---

## Handling larger datasets

The application uses database- and pipeline-level techniques to avoid treating a campaign as one large in-memory operation.

- **Chunked CSV ingestion:** CSV records are parsed and inserted in batches rather than issuing one database insert per lead.
- **Batched LLM classification:** multiple leads are classified per model request, reducing request overhead compared with one request per lead. The configured batch size should be checked in the current source before changing it.
- **Cursor-based database scans:** cursor pagination avoids large, increasingly expensive offset scans.
- **Persisted processing state:** campaign/job state is stored in PostgreSQL so the application can track the current processing stage.
- **Streamed export:** qualified rows can be fetched and written progressively rather than constructing one large CSV string in memory.

### Scaling boundary

The current deployment is a single web application that invokes the qualification pipeline through its API. For substantially larger workloads, the next architectural step would be to move long-running processing to a dedicated worker and queue.

A production-scale evolution could look like this:

```mermaid
flowchart LR
    UI[Next.js UI] --> API[API Service]
    API --> OBJ[Object Storage]
    API --> Q[Job Queue]
    Q --> W[Background Workers]
    W --> LLM[LLM Provider]
    W --> DB[(PostgreSQL)]
    API --> DB
    UI --> API
```

This would separate user-facing request lifetimes from long-running imports and LLM processing. It is a proposed scaling direction, not a claim that a queue/worker system is already deployed.

---

## LLM integration and reliability

Roister calls the Groq OpenAI-compatible chat-completions endpoint from server-side code.

The LLM is used for:

- Generating company-fit and title-fit prompts from ICP text.
- Classifying lead batches and returning structured results.

The application requests JSON output and must validate the response before persisting decisions. In particular, a valid response should contain the expected lead identifiers and a valid verdict for each requested lead.

### Production issues observed during testing

The following failure modes were encountered while testing the application:

#### 1. Groq token-per-minute limit (`HTTP 429`)

A classification request exceeded the model's available token-per-minute budget. The request's prompt and expected completion together required more tokens than were available in that minute.

**Engineering considerations:**

- Respect provider retry guidance such as `Retry-After` when present.
- Use bounded exponential backoff with jitter for transient rate limits.
- Reduce batch size or prompt size when token demand is too high.
- Limit concurrent requests to avoid bursts.
- Distinguish short-window rate limits from exhausted daily quotas; retrying an exhausted daily quota repeatedly will not help.
- Preserve already completed work when a later batch fails.

#### 2. Incomplete classification response

A batch requested five classifications but the model returned only four.

**Engineering considerations:**

- Validate response shape, lead IDs, verdict values, and result count.
- Detect missing or duplicate IDs instead of silently accepting partial output.
- Retry only missing/invalid records where safe.
- Do not mark an unclassified lead as qualified.
- Persist successful results before moving to the next batch.

These cases are important reliability tests for any LLM-backed batch-processing system. The list above documents observed failure modes and the safeguards expected of a robust implementation; it should not be read as proof that every listed improvement is already implemented.

---

## Observability and debugging

LLM workflows need visibility beyond a single success/failure status. When investigating a failed campaign, the useful diagnostic context is:

| Signal | Why it matters |
|---|---|
| Campaign ID and processing stage | Identifies which campaign and stage failed |
| Batch index and lead IDs | Narrows the failure to a specific unit of work |
| Provider/model and HTTP status | Separates application errors from provider errors |
| Request latency | Helps identify slow model or database operations |
| Retry count and backoff delay | Shows whether rate-limit recovery is working |
| Requested vs. returned classification count | Detects incomplete model output |
| Error category and sanitized message | Makes failures searchable without exposing secrets |
| Processed / pending / failed counts | Shows partial progress and recovery state |

**Logging safety:** never log API keys, database connection strings, full uploaded documents, or unnecessary personal lead data. Prefer campaign IDs, batch IDs, counts, and sanitized error metadata.

For an operational deployment, these events should be emitted as structured server-side logs and connected to an error-monitoring service. Do not claim a monitoring integration is active unless it is configured in the deployed environment.

---

## Technology stack

| Technology | Use |
|---|---|
| TypeScript | Application language |
| Next.js App Router | Full-stack web framework |
| React | User interface |
| Prisma | ORM and schema migrations |
| Neon PostgreSQL | Hosted relational database |
| Groq API | LLM inference |
| `csv-parse` | CSV parsing |
| `csv-stringify` | CSV generation |
| `pdf-parse` | ICP PDF text extraction |
| Render | Application hosting |

---

## Repository structure

```text
roister/
│
├── prisma/
│   ├── migrations/
│   └── schema.prisma
│
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   └── campaigns/
│   │   │       ├── [id]/
│   │   │       │   ├── export/
│   │   │       │   │   └── route.ts
│   │   │       │   ├── leads/
│   │   │       │   │   └── route.ts
│   │   │       │   ├── process/
│   │   │       │   │   └── route.ts
│   │   │       │   ├── upload/
│   │   │       │   │   └── route.ts
│   │   │       │   └── route.ts
│   │   │       └── route.ts
│   │   │
│   │   ├── campaigns/
│   │   │   ├── [id]/
│   │   │   │   └── page.tsx
│   │   │   ├── new/
│   │   │   │   └── page.tsx
│   │   │   └── page.tsx
│   │   │
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   └── page.tsx
│   │
│   └── lib/
│       ├── csvImport.ts
│       ├── emailRules.ts
│       ├── llm.ts
│       ├── nameCleaning.ts
│       ├── pipeline.ts
│       └── prisma.ts
│
├── prisma/
├── .env.example
├── .gitignore
├── package.json
├── package-lock.json
├── next.config.js
├── tsconfig.json
└── README.md
```

This is a high-level map; consult the repository for the complete route and module structure.

---

## Environment variables

Create a local `.env` file using `.env.example` as the reference.

```env
DATABASE_URL="your_neon_pooled_connection_string"
DIRECT_URL="your_neon_direct_connection_string"
GROQ_API_KEY="your_groq_api_key"
GROQ_MODEL="your_supported_groq_model"
```

| Variable | Description |
|---|---|
| `DATABASE_URL` | Neon pooled PostgreSQL connection string |
| `DIRECT_URL` | Neon direct connection string, used where required by Prisma |
| `GROQ_API_KEY` | Server-side Groq API key |
| `GROQ_MODEL` | Supported Groq model identifier |

Never commit `.env` or expose credentials in client-side code. Keep production secrets in the Render environment configuration.

---

## Run locally

### Prerequisites

- Node.js and npm
- A PostgreSQL database (the deployed project uses Neon)
- A Groq API key

### Setup

```bash
git clone https://github.com/connectwithaadi/Lead-List-Qualification.git
cd Lead-List-Qualification

npm install
```

Create `.env` from `.env.example`, then add valid database and Groq credentials.

```bash
npx prisma generate
npx prisma migrate dev
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

> If the repository's `package.json` or Prisma configuration specifies a different migration/bootstrap command, follow that checked-in configuration.

---

## Database migrations

For local development:

```bash
npx prisma migrate dev
```

For an already configured production database:

```bash
npx prisma migrate deploy
```

Commit migration files to source control. Use `migrate deploy` for production; do not run `migrate dev` against the production database.

---

## Deployment on Render

The public application is hosted on Render.

1. Push the repository to GitHub.
2. In Render, create or open the Web Service connected to this repository.
3. Configure the Node runtime and the build/start commands that match `package.json`.
4. Add the required environment variables (`DATABASE_URL`, `DIRECT_URL`, `GROQ_API_KEY`, and `GROQ_MODEL`) in the Render service settings.
5. Ensure Prisma Client generation is included in the build.
6. Apply committed production migrations using `npx prisma migrate deploy` through the deployment workflow or an approved one-off command.
7. Verify the deployed app by creating a test campaign, uploading the sample files, processing leads, and exporting the result.

**Live URL:** https://roister-ygh3.onrender.com

Keep the deployed service and its database available throughout the evaluation period. Confirm the service's current Render build and start commands in the dashboard rather than relying on generic defaults.

---

## Sample dataset and validation cases

The supplied mixed lead dataset contains 337 records and includes fields such as:

- `Email`
- `Organization`
- `Company Name`
- `Company Employee Count`
- `Company Industry`
- `Company Description`
- `Company Website`

The import mapping supports these source fields and simpler alternatives.

The dataset includes useful edge cases:

- Blank email addresses.
- Malformed email values.
- Case-variant duplicate email addresses.
- Personal email domains.
- Company/email domain mismatches.
- Company website values that need hostname extraction.
- Names containing prefixes such as `Dr.`.

Email normalization before duplicate detection is important because addresses that differ only by letter case should not be treated as separate contacts.

---

## Example run

The deployed campaign screenshot shows the following result for a 337-lead campaign:

| Metric | Result |
|---|---:|
| Total imported | 337 |
| After preprocessing | 37 |
| Dropped — blank email | 114 |
| Dropped — malformed email | 6 |
| Dropped — duplicate email | 7 |
| Dropped — personal email | 0 |
| Dropped — domain mismatch | 0 |
| Company fit | 6 |
| Title fit | 6 |
| Final qualified leads | 6 |

These are the results visible in the demonstrated campaign, not a guarantee that every ICP or dataset will produce the same counts.

---

## Known limitations and next steps

- **Large uploads:** request-body and application execution limits can constrain very large CSV files. Direct-to-object-storage uploads are a future improvement.
- **Worker isolation:** long-running LLM processing currently shares the web application's execution environment. A queue and dedicated worker would improve isolation.
- **Batch-level recovery:** stage-level processing state is not the same as a durable checkpoint after every individual LLM batch. Batch-level checkpoints should be implemented and tested before claiming exact mid-stage resume.
- **Provider quotas:** token and request limits can delay processing. Adaptive batching, bounded concurrency, and quota-aware scheduling would improve reliability.
- **Domain enrichment:** matching is more reliable when the CSV contains an authoritative company website/domain. Company-name-derived fallbacks are less reliable.
- **Monitoring:** centralized structured logs, error tracking, and campaign-level operational metrics would improve production diagnosis.

---

## Engineering decisions

- **LLM + deterministic rules:** use the model for semantic fit judgments and ordinary code for strict validation.
- **Batching:** reduce external API overhead while keeping batch size within provider token limits.
- **Relational persistence:** retain campaign, lead, and processing state in PostgreSQL.
- **Cursor pagination:** avoid large offset scans.
- **Explicit failure handling:** validate model output and surface incomplete or failed batches rather than silently accepting them.

---

## License

Add a license file if this repository is intended for reuse or distribution. Until then, no license is specified.
