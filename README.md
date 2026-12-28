# Website Scanner App

Hosted webdev audit app for scanning client websites and producing ADA, speed,
SEO, needed-update, and technical issue reports.

## Stack

- Next.js App Router, React, TypeScript, Tailwind
- PostgreSQL and Prisma
- Redis and BullMQ for scan workers
- Playwright, axe-core, WAVE API, and PageSpeed/Lighthouse scan adapters

## Local Setup

This machine is using Homebrew Postgres on `localhost:5432`.

```bash
npm install
brew services start postgresql@16
npm run db:migrate -- --name init
npm run dev
```

Redis is optional until the worker is fully wired. Leave `REDIS_URL` blank to
save scan records without queueing worker jobs.

Run the scan worker in a second terminal:

```bash
npm run scan:worker
```

## Environment

Copy `.env.example` to `.env` and add API keys when ready. Every key is
optional except `DATABASE_URL`; without a key the matching check falls back
to the built-in Lighthouse/browser checks.

- `DATABASE_URL` (required)
- `ANTHROPIC_API_KEY`: AI-written Website Maintenance Review (otherwise a rule-based draft plus a "Copy AI prompt" button)
- `GTMETRIX_API_KEY`: GTmetrix grade and report link
- `WAVE_API_KEY`: WAVE ADA/WCAG results
- `GOOGLE_SAFE_BROWSING_API_KEY`, `VIRUSTOTAL_API_KEY`: blocklist checks
- `REDIS_URL`: background worker queue
- `REPORT_AGENCY_NAME`: agency named in the review prompt

## Maintenance review flow

Enter a URL, and the scan runs speed (Lighthouse, GTmetrix), ADA (WAVE,
Lighthouse), SEO, and a real-browser check (console errors, mobile layout,
reCAPTCHA, cookie/privacy, SSL, screenshots). When it finishes, the report
page shows the Website Maintenance Review following the agency criteria, and
Download PDF renders `/scans/<id>/print` with Playwright. Screenshots are
stored in `.data/screenshots`.

Playwright needs its browser installed once: `npx playwright install chromium`.

## Commands

```bash
npm run dev
npm run build
npm run lint
npm run typecheck
npm run db:migrate
npm run db:studio
npm run scan:worker
```

See `docs/architecture.md` for the scan/report structure.

## Keeping the database small

- When a scan finishes, its findings are packed into one compressed column (`Scan.archivedFindings`) and the per-finding rows are removed. A full report takes about 21 KB instead of about 68 KB. Pages unpack them, so reports look the same.
- Evidence is trimmed before saving (long lists cut to 10 items, long text clipped).
- Delete a review from the trash icon on the home page or the report page, or use "Clean up" to delete reviews older than 30, 90, or 180 days. Deleting also removes the review's screenshots.
- Optional: set `REVIEW_RETENTION_DAYS` to delete older reviews automatically whenever a new review starts.
- Reports saved before packing existed can be packed with `npm run db:pack-reports`.
