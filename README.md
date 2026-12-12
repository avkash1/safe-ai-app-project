# Morning Service Brief

An actionable 10-minute morning operations dashboard built with Next.js 16 (App Router), TypeScript, and Tailwind CSS for reviewing 30 days of telemetry across 8 production services.

## Run with One Command

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

To run tests, lint, and production build:

```bash
npm test
npm run lint
npm run build
npm run start
```

## Developer Documentation

Full onboarding guides live in [`docs/`](./docs/README.md):

- [Getting Started](./docs/getting-started.md) - Setup, scripts, and Next.js 16 / Node 24 notes
- [Architecture & API](./docs/architecture.md) - Repo layout, SSR + `/api/usage` contract, and `cacheComponents` config
- [Data Pipeline & Anomaly Handling](./docs/data-pipeline.md) - Sanitization rules, metric math, and alert thresholds
- [UI & Design System](./docs/ui-and-design-system.md) - Color palette, `TrendChart`, and `MorningDashboard` state
- [Testing & Contributing](./docs/testing-and-contributing.md) - Test coverage, React 19 ESLint rules, and next steps

## What the Dashboard Surfaces

1. **Automated Morning Inspection Findings**: Compares each service's recent trailing window (last 7 days) against its earlier baseline and fleet unit-cost median:
   - **`search` (`ap-southeast-1`) [Action needed]**: Error rate climbed from 0.61% baseline to 2.57% over the last 7 days (peaking at 3.59% on 2026-10-30), and weighted p95 latency rose from 245 ms to 1,059 ms (1,389 ms peak) on flat request volume.
   - **`reports` (`eu-west-1`) [Watch]**: Chronically slow (948 ms weighted p95) and expensive per request ($4,547 per 1M requests, roughly 19x `web-gateway`).
2. **Three Decision KPIs**: Reliability (error rate + failed requests + recent change in percentage points), Latency (request-weighted p95 + peak callout), and Spend (valid USD spend + cost per 1M requests).
3. **Filters & Exploration**: Filter by service (pill bar or scorecard click), date range presets or custom `startDate`/`endDate`, and live search across service, region, date, or data-quality flags. All filters query `GET /api/usage`.

## Rough Edges Found & Handled in `src/lib/usage.ts`

1. **Duplicate record (`2026-10-12`, `payments-api`)**: Identical row appeared twice (241 raw rows -> 240 clean rows). Deduplicated so daily requests and spend are not double-counted.
2. **Mislabeled service collision (`2026-10-19`, `"Payments-API"`)**: Naive lowercasing would collide with the real `payments-api` row on `2026-10-19` (`95,398` requests, `183 ms` p95) while `web-gateway` was missing on that date. The sanitizer detects the collision, matches region (`ap-south-1`) and traffic/latency baseline (`588,035` requests, `46 ms` p95), reassigns the row to `web-gateway`, and logs the repair. Non-colliding casing variants are normalized to lowercase.
3. **Negative cost (`2026-10-09`, `search`, `-$130.28`)**: Excluded from spend totals and unit-cost denominators (preserving raw value in the Data Quality Audit) instead of silently subtracting $130.28 from Oct 9 spend.
4. **Missing `p95_ms` (`null` on `2026-10-05` `media-resize` and `2026-10-15` `auth-api`)**: Kept as `null` and excluded from weighted p95 denominators rather than coercing to `0 ms`. Rendered with hollow gap markers on the chart.
5. **Out-of-order ingestion (`2026-10-25` `ledger` appearing after `2026-10-26`)**: Sorted deterministically by `(date, service)`.

## Assure Inspections x WAWM Shared Inbox Note

An operations lead with ten minutes each morning benefits from pairing automated inspection verdicts (like Assure's pass/watch/fail checks) with direct team handoffs (like WAWM's shared WhatsApp inbox). The morning banner lets the lead mark findings triaged for the morning session and copy a structured escalation note ready to paste into a shared team thread.

## One Thing I Would Change Next

Persist triage acknowledgements, ownership, and thresholds in a lightweight backing store (such as SQLite or Postgres) instead of browser `localStorage`, and validate incoming telemetry with a strict schema (e.g. Zod) plus an explicit quarantine bucket when a mislabeled row cannot be unambiguously matched to a missing service.
