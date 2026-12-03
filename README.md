# roister — Lead List Qualification

A full-stack app that imports a leads CSV + an ICP PDF, auto-generates company-fit and
title-fit prompts, scores every lead against the ICP with an LLM, applies deterministic
post-fit data checks (personal email / domain match / name cleaning), and exports the
final qualified list.

## Architecture

- **Next.js (App Router)** is used for both frontend and backend: the API routes under
  `src/app/api/*` are the "Node.js backend," and the pages under `src/app/*` are the UI.
  This keeps it a single deployable unit on Vercel.
- **Prisma + Neon Postgres** store `Campaign`, `Lead`, and `ProcessingJob` rows. See
  `prisma/schema.prisma`.
- **Groq API** (`src/lib/llm.ts`, OpenAI-compatible `/openai/v1/chat/completions` endpoint,
  called via plain `fetch` — no SDK dependency) is used for two things:
  1. Generating the company-fit / title-fit prompts from the ICP PDF text.
  2. Classifying leads in **batches** (default 20 leads/request, not 1 request/lead),
     with `response_format: { type: "json_object" }` for reliable structured output.
- **Pipeline** (`src/lib/pipeline.ts`) implements each stage from the spec as its own
  function: preprocessing → prompt generation → company fit → title fit → post-fit
  checks → finalize. `src/app/api/campaigns/[id]/process/route.ts` runs them in order.

## How large datasets are handled

1. **Streaming CSV import** (`src/lib/csvImport.ts`): the file is parsed as a stream
   (`csv-parse`) and inserted with `createMany` in batches of 500 rows, rather than
   loading the whole file into memory or doing one `INSERT` per row. A row that fails
   to parse is recorded with `importError` and the import continues.
2. **Batch LLM calls**: company-fit and title-fit classification send ~25 leads per
   LLM request instead of one call per lead. For a 10,000-lead campaign that's ~400
   calls per stage instead of 10,000 — this is the single biggest cost/latency lever.
3. **Cursor-based pagination everywhere** (`cursor: { id }` instead of `OFFSET`) when
   scanning leads for each stage, so performance doesn't degrade as the table grows.
4. **Resumable, idempotent stages**: each pipeline stage only operates on leads that
   are still `PENDING` (or haven't been assigned a `dropStage`) for that stage. The
   `ProcessingJob` row tracks which `stage` a campaign is on. If the process is
   interrupted (e.g. a serverless function timeout on a very large file), re-calling
   `POST /api/campaigns/:id/process` resumes from the current stage and only processes
   the leads not yet handled — it does not restart from the top or reprocess already-
   classified leads. This covers the "stop/resume" and "recover interrupted jobs" nice-
   to-haves at the stage granularity; see "Known limitations" below for taking this
   further to batch-level resumption within a single stage.
5. **Export is streamed**: `GET /api/campaigns/:id/export` writes CSV rows to the
   HTTP response as a stream, page by page from the DB, instead of building the whole
   CSV string in memory first.

## Known limitations / what I'd improve with more time

- For very large CSV uploads (tens of MB+), serverless function body-size and duration
  limits become the binding constraint. The production fix is to upload the file
  directly to object storage (e.g. Vercel Blob / S3) via a signed URL, then have a
  background worker (or a queued serverless invocation) stream it from there — the
  `importLeadsCsv` function itself is already storage-agnostic (just takes a Buffer)
  so swapping the source is a small change.
- Resumability currently applies at the granularity of pipeline stages. Resuming mid-
  stage (e.g. partway through company-fit batches) would need `lastBatchIndex` on
  `ProcessingJob` to be updated after each LLM batch and checked on restart — the
  schema already has the field reserved for this.
- The "company domain" used for the post-fit domain-match check is read from the CSV
  if a domain/website column exists; if the CSV has no such column, the check falls
  back to comparing the email domain against a normalized slug of the company name,
  which is weaker. A real ICP/enrichment pass (e.g. via Clearbit-style lookup) would
  improve this.

## Running locally

```bash
npm install
cp .env.example .env     # fill in your Neon connection strings + Anthropic API key
npx prisma migrate dev   # creates tables in your Neon DB
npm run dev              # http://localhost:3000
```

## Deploying

1. Push this repo to GitHub.
2. Import it into Vercel.
3. Add the three env vars from `.env.example` in the Vercel project settings.
4. Vercel's build step runs `prisma generate && next build` (see `package.json`).
5. After the first deploy, run `npx prisma migrate deploy` (pointed at the production
   `DATABASE_URL`) once to create the tables.

## Notes on the real sample data

The provided `roister_market_research_mixed.csv` export uses columns like `Email`,
`Organization`, `Company Name`, `Company Employee Count`, `Company Industry`,
`Company Description`, and `Company Website` (not generic `company`/`domain` names) —
`src/lib/csvImport.ts` maps to these specifically, with fallbacks for simpler CSVs.
It also contains deliberate edge cases worth knowing about when testing:
- ~114/337 rows have a blank email, 6 malformed (`not-an-email`, `a@b`), 7 case-
  variant duplicates (e.g. `DUPLICATE@ACME.COM` vs `duplicate@acme.com`) — the
  dedup logic normalizes to lowercase before comparing, so these are caught.
- A block of `Acme Inc` / `acme.com` test rows exercises every row of the domain-
  matching table from the spec (`jane@gmail.com`, `lee@otherco.com`, `pat@acme.io`,
  `john@acme.com`, etc.) and a few `Dr. Jane` name-cleaning cases.
- `Company Website` is parsed into a bare hostname (`extractDomain` in
  `csvImport.ts`) and stored as `rawCompanyDomain` on each lead — this is the
  authoritative signal for the post-fit domain-match check, rather than guessing
  from the company name.

## Tech stack

TypeScript · Next.js (App Router) · Prisma · Neon Postgres · Groq API
