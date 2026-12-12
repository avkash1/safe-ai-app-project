# Developer Documentation

Welcome to **Morning Service Brief** (`safe-ai-app`), a Next.js 16 + TypeScript operations dashboard that turns 30 days of imperfect service telemetry across 8 production services into a 10-minute morning triage brief.

## Reading Order for New Developers

1. [Getting Started](./getting-started.md) - Prerequisites, one-command local startup, npm scripts, and Next.js 16 environment notes.
2. [Architecture & API](./architecture.md) - Repository layout, Server/Client rendering flow, Next.js 16 `cacheComponents` config, and the `GET /api/usage` contract.
3. [Data Pipeline & Anomaly Handling](./data-pipeline.md) - Raw dataset shape, the 5 data rough edges handled in `src/lib/usage.ts`, metric formulas, and regression detection thresholds.
4. [UI & Design System](./ui-and-design-system.md) - Color palette, typography, SVG `TrendChart`, `MorningDashboard` state & `localStorage` triage sync, and the Assure x WAWM workflow note.
5. [Testing & Contributing](./testing-and-contributing.md) - Running `node --test`, ESLint React 19 rules, adding new checks, and known limitations.

## Repository Map

```text
safe-ai-app/
|-- AGENTS.md                          # Next.js 16 agent/developer rules (check node_modules/next/dist/docs/)
|-- next.config.ts                     # cacheComponents: true, partialPrefetching: true, Turbopack CSS rule
|-- package.json                       # Scripts (dev, build, start, lint, test) and dependencies
|-- tsconfig.json                      # Strict TS, @/* path alias, allowImportingTsExtensions: true
|-- docs/                              # Project documentation (this directory)
`-- src/
    |-- app/
    |   |-- globals.css                # Warm-paper palette tokens and font stacks
    |   |-- layout.tsx                 # RootLayout with metadata and light warm-paper body
    |   |-- page.tsx                   # Server Component: fetches initial dashboard payload
    |   `-- api/
    |       `-- usage/
    |           `-- route.ts           # GET /api/usage Route Handler
    |-- components/
    |   |-- MorningDashboard.tsx       # Client dashboard, filters, KPIs, scorecard, ledger, triage
    |   `-- TrendChart.tsx             # Zero-dependency interactive SVG chart
    |-- data/
    |   `-- usage-raw.json             # 241 raw telemetry rows (2026-10-01 to 2026-10-30)
    `-- lib/
        |-- usage.ts                   # Pure sanitization, rollup, and insight engine
        |-- usage-store.ts             # Module-level sanitized dataset cache + query entry point
        `-- usage.test.ts              # Node 24 built-in unit tests for usage.ts
```

## Quick Commands

```bash
npm run dev     # Start dev server at http://localhost:3000
npm test        # Run unit tests via Node 24 built-in test runner
npm run lint    # Run ESLint (Core Web Vitals + TypeScript + React 19 hooks rules)
npm run build   # Typecheck and create production build
npm run start   # Serve the production build
```
