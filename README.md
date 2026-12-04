# Roister - AI-Powered Lead List Qualification

Roister is a full-stack application that qualifies B2B leads against an Ideal Customer Profile (ICP). It accepts an ICP PDF and a leads CSV, generates company-fit and title-fit evaluation prompts, classifies leads using the Groq API, applies deterministic data-quality checks, and exports qualified leads.

**Live application:** https://roister-ygh3.onrender.com  
**GitHub repository:** https://github.com/connectwithaadi/Lead-List-Qualification

---

## What Roister does

A user creates a campaign, uploads an ICP document and a CSV of leads, then runs a qualification pipeline. The application evaluates company fit and job-title fit separately, applies deterministic email/domain/name checks, stores the results, and makes qualified leads available for CSV export.

### Main capabilities

- Campaign creation and campaign-level result summaries.
- ICP PDF text extraction and AI-generated evaluation prompts.
- CSV import with source-header normalization.
- Company-fit and title-fit classification through Groq.
- Deterministic checks for blank, malformed, duplicate, personal, and domain-mismatched email addresses.
- First-name and company-name cleaning.
- PostgreSQL persistence through Prisma.
- Cursor-based database scans and batched writes.
- Qualified-lead CSV export.

---

## Application Screenshots

### Campaign Dashboard
![Campaigns](docs/screenshots/campaigns.png)

### Campaign Overview
![Campaign Overview](docs/screenshots/campaign-overview.png)

### Editable AI Prompts
![Prompts](docs/screenshots/prompts.png)

### Qualified Leads
![Leads](docs/screenshots/leads.png)

---

## Architecture

Roister is a single Next.js application. The React frontend and server-side API routes are part of the same deployable application.

```mermaid
flowchart TB
    USER[User] --> UI[Next.js / React UI]
    UI <--> API[Next.js API Routes]

    API --> UPLOAD[Campaign Upload API]
    API --> PROCESS[Process API]
    API --> LEADS[Leads API]
    API --> EXPORT[CSV Export API]

    UPLOAD --> PDF[ICP PDF Extraction]
    UPLOAD --> CSV[CSV Import]
    CSV --> DB[(Neon PostgreSQL)]

    PROCESS --> PIPE[Qualification Pipeline]
    PIPE --> PRE[Preprocessing]
    PIPE --> PROMPT[ICP Prompt Generation]
    PROMPT <--> GROQ[Groq API]
    PIPE --> COMPANY[Company Fit]
    COMPANY <--> GROQ
    PIPE --> TITLE[Title Fit]
    TITLE <--> GROQ
    PIPE --> POST[Post-Fit Validation]
    PIPE --> FINAL[Finalization]

    PIPE <--> PRISMA[Prisma ORM]
    API <--> PRISMA
    PRISMA <--> DB
    EXPORT --> DB
```

### Technology layers

| Layer | Technology | Responsibility |
|---|---|---|
| Frontend | React, Next.js | Campaign UI and result views |
| Backend | Next.js App Router API routes | Upload, processing, lead retrieval, and export |
| Pipeline | TypeScript | Orchestrates qualification stages |
| LLM | Groq API | Prompt generation and fit classification |
| Data access | Prisma ORM | Database queries and updates |
| Database | Neon PostgreSQL | Campaign, lead, and processing-job persistence |
| Hosting | Render | Public web application deployment |

---

## Repository structure

The following structure reflects the supplied project files. Additional routes or components may exist in the repository.

```text
roister/
├── prisma/
│   ├── migrations/
│   └── schema.prisma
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
│   │   ├── campaigns/
│   │   │   ├── [id]/page.tsx
│   │   │   ├── new/page.tsx
│   │   │   └── page.tsx
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   └── page.tsx
│   └── lib/
│       ├── csvImport.ts
│       ├── emailRules.ts
│       ├── llm.ts
│       ├── nameCleaning.ts
│       ├── pipeline.ts
│       └── prisma.ts
├── .env.example
├── package.json
├── package-lock.json
├── next.config.js
└── tsconfig.json
```

### Important modules

| File | Responsibility |
|---|---|
| `src/lib/csvImport.ts` | Stream-parses CSV input, maps source headers, extracts company domains, and inserts leads in batches |
| `src/lib/emailRules.ts` | Email validation and post-fit email/domain rules |
| `src/lib/nameCleaning.ts` | First-name and company-name normalization |
| `src/lib/llm.ts` | Groq client, retry handling, prompt generation, and batched classification |
| `src/lib/pipeline.ts` | Preprocessing, fit classification, post-fit checks, finalization, and stage orchestration |
| `src/lib/prisma.ts` | Shared Prisma client |
| `src/app/api/campaigns/[id]/process/route.ts` | Starts the campaign pipeline and records execution failures |
| `prisma/schema.prisma` | Campaign, Lead, ProcessingJob, and pipeline enums |

---

## End-to-end workflow

```mermaid
flowchart TD
    A[Create Campaign] --> B[Upload ICP PDF]
    A --> C[Upload Leads CSV]

    B --> D[Extract ICP Text]
    D --> E[Generate Company-Fit Prompt]
    D --> F[Generate Title-Fit Prompt]

    C --> G[Parse CSV Stream]
    G --> H[Insert Leads in Batches]
    H --> I[Preprocessing]

    I --> J[Blank Email Check]
    J --> K[Malformed Email Check]
    K --> L[Duplicate Email Check]

    L --> M[Company-Fit Classification]
    M --> N[Title-Fit Classification]
    N --> O[Personal Email Check]
    O --> P[Company Domain Check]
    P --> Q[Name Cleaning]
    Q --> R[Final Qualification]
    R --> S[CSV Export]
```

### Pipeline stages

1. **Preprocessing**
   - Scans leads using cursor-based pagination.
   - Drops blank email addresses.
   - Drops malformed email addresses.
   - Detects duplicate emails after trimming and lowercasing.
   - Uses grouped `updateMany` operations for drop updates.

2. **Prompt generation**
   - Loads the campaign's extracted ICP text.
   - Calls Groq to generate separate company-fit and title-fit prompts.
   - Persists both prompts on the campaign.

3. **Company-fit classification**
   - Selects eligible leads whose company-fit value is `PENDING`.
   - Sends up to three leads per classification batch.
   - Stores `FIT` or `NO_FIT` results.
   - Drops leads classified as `NO_FIT`.

4. **Title-fit classification**
   - Evaluates only leads that passed company fit.
   - Sends up to three leads per classification batch.
   - Stores title-fit decisions and drops non-matching titles.

5. **Post-fit checks**
   - Evaluates personal email and company-domain conditions.
   - Cleans first names and company names.
   - Uses bulk updates for drop decisions and chunked transactions for cleaned fields.

6. **Finalization**
   - Marks leads as qualified only when they have no drop stage, no import error, and both company and title fit are `FIT`.
   - Updates the campaign's final qualified count and status.

---

## Large-dataset handling

The implementation uses several techniques to reduce memory use and database overhead.

### 1. Streaming CSV parsing

`src/lib/csvImport.ts` uses `csv-parse` with a Node.js readable stream. It does not first convert the entire CSV into an array of lead objects.

The importer maps common header variations case-insensitively, including:

- `Email`, `Email Address`, and `Work Email`
- `First Name` and `Last Name`
- `Company Name`, `Company`, and `Organization`
- `Company Employee Count`
- `Company Industry`
- `Company Description`
- `Company Website`

Company website values are normalized to a hostname and stored as `rawCompanyDomain`.

### 2. Batched database inserts

The CSV importer uses:

```ts
const IMPORT_BATCH_SIZE = 500;
```

It inserts records through Prisma `createMany` in groups of up to 500 rows rather than issuing one insert per lead.

### 3. Batched LLM classification

The LLM classification batch size is:

```ts
export const LLM_BATCH_SIZE = 3;
```

Company-fit and title-fit classification therefore send up to three leads per model request. This keeps each classification prompt relatively small, which can help control token usage and reduce the chance of exceeding model token limits.

### 4. Cursor-based pagination

Pipeline scans use an ordered ID cursor and a bounded page size:

```ts
const PAGE_SIZE = 500;
```

The implementation fetches the next page using the last observed ID rather than progressively increasing an SQL `OFFSET`.

### 5. Grouped and chunked database updates

- Drop decisions are grouped into ID arrays and applied with `updateMany`.
- Cleaned fields are updated in chunks of 100 using Prisma transactions.

### 6. Persisted processing metadata

`ProcessingJob` stores the current pipeline stage, status, `lastBatchIndex`, and error message. The current pipeline updates the stage and status as it moves through the workflow.

**Recovery boundary:** the supplied `runFullPipeline` implementation starts by advancing to `PREPROCESS` and then executes each stage in sequence. It does not currently read the saved stage to resume from that stage, and the supplied pipeline does not update `lastBatchIndex` after each LLM batch. Therefore, persisted stage metadata should not be described as complete stage-level or batch-level resume functionality.

---

## Groq integration and response validation

The LLM client in `src/lib/llm.ts` calls the Groq OpenAI-compatible chat-completions endpoint:

```text
https://api.groq.com/openai/v1/chat/completions
```

The model is configured using `GROQ_MODEL`, with a code fallback of `llama-3.3-70b-versatile`.

### Prompt generation

The application sends the extracted ICP text to Groq and requests a JSON object containing:

- `companyFitPrompt`
- `titleFitPrompt`

The returned fields are checked to ensure both are strings before being saved.

### Classification response format

Each classification batch requests a JSON object containing a `results` array. Each result must include a lead ID and one of two verdicts:

- `fit`
- `no_fit`

The classification code validates the returned IDs and verdicts, rejects unexpected or duplicate IDs, and detects missing classifications.

### Missing-result retry

The classifier retries only records that were not returned in a previous valid response, up to:

```ts
const MAX_CLASSIFICATION_ATTEMPTS = 3;
```

If records remain unclassified after the configured attempts, the function throws an error containing the missing IDs. This prevents an incomplete response from being silently treated as a complete classification.

---

## Rate-limit and network handling

The Groq client includes:

- Up to five retries after the initial request for retryable HTTP failures.
- Retries for network errors.
- Retry handling for HTTP `429` and `5xx` responses.
- `Retry-After` header parsing in seconds or HTTP-date form.
- Fallback parsing for provider messages such as `try again in 2.5s`.
- Exponential backoff with a configured maximum delay.
- A 1.5-second delay after each company-fit or title-fit classification batch.

Relevant configuration in `src/lib/llm.ts`:

```ts
const MAX_RETRIES = 5;
const BASE_DELAY_MS = 2000;
const MAX_DELAY_MS = 30000;
const REQUEST_DELAY_MS = 1500;
const MAX_CLASSIFICATION_ATTEMPTS = 3;
```

The request delay is applied by the classification wrapper after a batch. It is not a global rate limiter across concurrent campaigns.

---

## Production issues observed during testing

### 1. Groq token-per-minute limit (`HTTP 429`)

A classification request exceeded the configured model token-per-minute budget.

**Why it matters:** even a small number of leads can produce a large prompt and completion. Request count alone is not a reliable measure of token consumption.

**Current code response:** the Groq client retries `429` responses, reads retry guidance when available, and applies a bounded delay. Classification batches are configured to contain up to three leads.

**Further improvements:** add jitter, a shared concurrency/rate limiter, token-aware batch sizing, and quota-aware handling for exhausted daily limits.

### 2. Incomplete classification response

A classification request expected five results but received only four.

**Current code response:** the classifier checks returned IDs and verdicts, identifies missing records, and retries only those missing records up to three classification attempts. If the response remains incomplete, it throws an explicit error.

**Further improvements:** add tests for malformed JSON, duplicate IDs, unexpected IDs, invalid verdicts, and repeated incomplete responses. Consider persisting each successfully completed batch before moving to the next one.

---

## Observability and error handling

The current implementation uses server-side console logs for basic operational visibility.

Examples include:

- Pipeline start and completion messages with campaign IDs.
- Groq retry messages with HTTP status and retry delay.
- Classification attempt counts.
- Missing classification IDs.
- Pipeline failure message and stack trace.
- Database failure while attempting to persist pipeline error state.

The process API also attempts to update the `ProcessingJob` status to `error` and the campaign status to `FAILED` when pipeline execution fails.

### Observability improvements to consider

For a more production-ready system, add structured logs and monitoring for:

| Signal | Purpose |
|---|---|
| Campaign ID and pipeline stage | Locate the affected workflow |
| Batch index and record count | Identify a failing batch |
| LLM provider/model and HTTP status | Separate provider and application failures |
| Request latency | Monitor slow API calls |
| Retry count and delay | Understand rate-limit behavior |
| Expected vs. returned result count | Detect incomplete model output |
| Processed, pending, and failed counts | Measure progress |
| Sanitized error category | Support debugging without exposing secrets |

Never log API keys, database URLs, or unnecessary personal lead data. Client-facing errors should be sanitized; detailed diagnostics should remain server-side.

---

## Database design

Roister uses PostgreSQL through Prisma.

### Campaign

Stores campaign metadata, ICP text, generated prompts, status, timestamps, and denormalized counters such as:

- Total imported leads.
- Preprocessing drop counts.
- Company-fit and title-fit counts.
- Personal email and domain mismatch counts.
- Final qualified count.

### Lead

Stores raw imported fields, cleaned fields, company-fit and title-fit results, drop stage/reason, qualification status, import errors, and extra source CSV data.

Indexes are defined for campaign ID, campaign/drop stage, and campaign/qualification status.

### ProcessingJob

Stores one processing job per campaign, including:

- Current pipeline stage.
- Last batch index field.
- Job status.
- Error message.
- Updated timestamp.

The complete schema is available in `prisma/schema.prisma`.

---

## Environment variables

Create a `.env` file in the project root using `.env.example` as a template.

```env
DATABASE_URL="your_neon_pooled_connection_string"
DIRECT_URL="your_neon_direct_connection_string"
GROQ_API_KEY="your_groq_api_key"
GROQ_MODEL="llama-3.3-70b-versatile"
```

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `DIRECT_URL` | Direct PostgreSQL connection string for Prisma |
| `GROQ_API_KEY` | Server-side Groq API key |
| `GROQ_MODEL` | Groq model identifier |

Never commit `.env` or expose credentials in browser-side code.

---

## Local setup

### Prerequisites

- Node.js
- npm
- PostgreSQL database (the deployed project uses Neon)
- Groq API key

### 1. Clone the repository

```bash
git clone https://github.com/connectwithaadi/Lead-List-Qualification.git
cd Lead-List-Qualification
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create `.env` from `.env.example` and add the database and Groq credentials.

### 4. Generate Prisma Client

```bash
npx prisma generate
```

### 5. Apply local migrations

```bash
npx prisma migrate dev
```

### 6. Start the development server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## Database migrations

For local development:

```bash
npx prisma migrate dev
```

For production:

```bash
npx prisma migrate deploy
```

Commit migration files to source control. Use `migrate deploy` for production databases.

---

## Deployment

The application is publicly hosted on Render:

**https://roister-ygh3.onrender.com**

Deployment checklist:

1. Connect the GitHub repository to a Render Web Service.
2. Configure the Node.js runtime.
3. Use build and start commands that match the repository's `package.json`.
4. Configure `DATABASE_URL`, `DIRECT_URL`, `GROQ_API_KEY`, and `GROQ_MODEL` in Render.
5. Ensure Prisma Client generation is included in the build.
6. Apply committed migrations using `npx prisma migrate deploy`.
7. Test campaign creation, file upload, pipeline processing, lead results, and CSV export.
8. Keep the service and database available throughout the evaluation period.

---

## Demonstrated sample run

The deployed application screenshot for the sample campaign shows:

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

These values describe the demonstrated campaign run. Results will vary with the uploaded dataset and ICP.

---

## Known limitations and future improvements

1. **True resumability:** use the saved processing stage to resume from the correct stage, and persist a durable checkpoint after each completed LLM batch.
2. **CSV parser failure handling:** distinguish parser-stream errors from row-mapping/database errors, and ensure a failed batch is not repeatedly reused as if it were valid.
3. **Global rate limiting:** coordinate request concurrency across campaigns instead of relying only on a delay inside individual classification wrappers.
4. **Token-aware batching:** adjust batch sizes using estimated prompt and completion tokens.
5. **Retry jitter:** add randomized jitter to reduce synchronized retries under provider rate limits.
6. **Safe error responses:** return sanitized client messages while retaining useful server-side diagnostic context.
7. **Background workers:** move long-running imports and LLM processing to a queue and dedicated worker for larger workloads.
8. **Direct file uploads:** use object storage and signed uploads for very large CSV/PDF files.
9. **Monitoring:** integrate structured logging, error tracking, and campaign-level metrics.
10. **Automated tests:** add unit, integration, and end-to-end tests for import edge cases, pipeline recovery, LLM response validation, and export.

---

## Engineering principles

Roister separates semantic AI decisions from deterministic application rules:

- The LLM evaluates whether a company and job title match the ICP.
- Application code validates emails, detects duplicates, checks domains, cleans names, and determines final qualification.
- PostgreSQL stores campaign and lead state.
- Batch processing and cursor pagination reduce unnecessary database and API overhead.
- Explicit response validation prevents incomplete LLM output from being silently accepted.

This separation makes the workflow easier to inspect, debug, and improve.

---

## License

No license is specified unless a license file is added to the repository.
