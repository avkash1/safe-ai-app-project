# Testing & Contributing

## Running Automated Tests

```bash
npm test
```

`npm test` executes `node --test src/lib/usage.test.ts` using Node 24's built-in test runner and native TypeScript type stripping.

### What `src/lib/usage.test.ts` Verifies

1. **30-day dataset sanitization (`sanitizeUsageRecords`)**:
   - Raw input has `241` rows; sanitized output has `240` rows.
   - Chronological ordering by `(date, service)`.
   - Exact duplicate removal on `2026-10-12` (`payments-api`).
   - Collision-aware reassignment of `"Payments-API"` on `2026-10-19` to `web-gateway` (`588,035` requests) without overwriting `payments-api` (`95,398` requests).
   - Negative cost (`-$130.28` on `2026-10-09` `search`) converted to `cost_usd: null` with `rawCostUsd: -130.28` preserved and `negative_cost` flag attached.
   - Null `p95_ms` on `2026-10-05` (`media-resize`) and `2026-10-15` (`auth-api`) preserved as `null` with `missing_p95` flag.
2. **Non-colliding casing normalization**:
   - Verifies `"Auth-API"` on a day without an existing `auth-api` row normalizes cleanly to `"auth-api"` with `casing_normalized`.
3. **Dashboard aggregation & regression flagging (`buildUsageDashboard`)**:
   - Confirms `8` services, `missingP95Count === 2`, and `invalidCostCount === 1`.
   - Verifies `search` is flagged `critical` and `reports` is flagged `watch`.
   - Verifies filtering to `service: "reports"` preserves its `watch` status (because fleet median is computed from `dateAndSearchRecords` via `fleetServices`).
   - Verifies single-day `media-resize` (`2026-10-05`) returns `weightedP95Ms: null` rather than `0`.

## Linting & Production Build Checks

Before opening a PR or committing changes, run all three checks:

```bash
npm test
npm run lint
npm run build
```

### ESLint / React 19 Gotchas
`eslint-config-next` (`16.5.1`) enforces React 19 hook rules including `react-hooks/set-state-in-effect`:
- Avoid calling `setState` synchronously inside `useEffect` (for example reading `localStorage` on mount). Use `useSyncExternalStore` or lazy state/async callbacks instead.

### TypeScript Rules for Node 24 Type-Stripping
Because `src/lib/usage.ts` is imported directly by `src/lib/usage.test.ts` under `node --test`:
- Stick to erasable TypeScript syntax in `src/lib/usage.ts` and `src/lib/usage.test.ts` (avoid `enum` or constructor parameter properties).
- Keep relative imports inside `src/lib/usage.test.ts` using explicit `.ts` extensions (`from "./usage.ts"`).

## Known Limitations & Suggested Next Steps

1. **Client-only triage state**: Triage flags currently live in browser `localStorage`. Moving triage acknowledgements and assignees to a lightweight database (SQLite or Postgres) with a `POST /api/triage` endpoint would support multi-user morning handoffs.
2. **Strict ingestion schema + quarantine**: Adding runtime schema validation (such as Zod) and quarantining unresolvable service-name collisions instead of falling back to lowercase normalization would harden the pipeline for live ingestion feeds.
3. **Configurable SLO thresholds**: Moving regression thresholds (`2.0x` error/p95 spike, `800 ms` latency watch, `3.5x` fleet unit cost) into per-service SLO config would make the scorecard adaptable as services scale.
