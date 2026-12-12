# Architecture & API

## High-Level Flow

```text
src/data/usage-raw.json (241 raw rows)
        |
        v  (loaded once at module init)
src/lib/usage-store.ts  ---> sanitizeUsageRecords() in src/lib/usage.ts
        |
        +---> src/app/page.tsx (Server Component, initial SSR payload)
        |         `---> MorningDashboard (Client Component)
        |                   `--- filter change ---> fetch("/api/usage?...")
        |
        `---> src/app/api/usage/route.ts (GET Route Handler)
                  `---> buildUsageDashboard(records, issues, totalRawRows, filters)
```

### Why Both SSR and `/api/usage`?
1. **Instant First Paint**: `src/app/page.tsx` calls `getUsageDashboardData()` directly on the server and passes `initialData` into `<MorningDashboard initialData={initialData} />`. Because `getUsageDashboardData()` reads static JSON without runtime request headers, Next.js 16 prerenders `/` cleanly as static HTML (`○ /`).
2. **Live API-Driven Filtering**: Any user change to service pills, date presets/inputs, or search query triggers a `fetch("/api/usage?...")` call (guarded by `AbortController` and a `150ms` search debounce) against `src/app/api/usage/route.ts` (`ƒ /api/usage`).

## Configuration Details

### `next.config.ts`
- `cacheComponents: true`: Enables Next.js 16 Cache Components and Partial Prerendering behavior.
- `partialPrefetching: true`: Explicitly opted in as required by Next.js 16 when `cacheComponents` is enabled.
- `turbopack.rules["*.css"]`: Uses `@tailwindcss/turbopack` (`4.3.3`) for Tailwind CSS v4.

### `tsconfig.json`
- `"strict": true`
- `"noEmit": true`
- `"allowImportingTsExtensions": true`
- `"paths": { "@/*": ["./src/*"] }`

## API Reference: `GET /api/usage`

Defined in `src/app/api/usage/route.ts`.

### Query Parameters

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `service` | `string` | `"all"` | Canonical service name (for example `search`, `reports`, `web-gateway`) or `"all"`. |
| `startDate` | `string` | dataset `minDate` (`2026-10-01`) | Inclusive `YYYY-MM-DD` start filter. |
| `endDate` | `string` | dataset `maxDate` (`2026-10-30`) | Inclusive `YYYY-MM-DD` end filter. |
| `q` | `string` | `""` | Case-insensitive substring match against `service`, `region`, `date`, or `flags` (such as `missing_p95`, `negative_cost`, `service_reassigned`). |

### Response Shape (`UsageApiResponse`)

```ts
{
  records: CleanUsageRecord[];       // Filtered daily telemetry rows, sorted by date & service
  services: ServiceSummary[];        // Rollups for services matching all active filters
  fleetServices: ServiceSummary[];   // Rollups for all services matching date + search (ignores service filter)
  summary: UsageDashboardSummary;    // Top-level KPIs for the active filter slice
  insights: MorningInsight[];        // Automated Action Needed / Watch findings
  dataQuality: {
    totalRawRows: number;            // 241 for the included dataset
    cleanRowCount: number;           // 240 after exact duplicate removal
    issueCount: number;              // Total logged DataQualityIssue entries (6)
    issues: DataQualityIssue[];      // Auditable list of repairs and flags
  };
  meta: {
    minDate: string;                 // "2026-10-01"
    maxDate: string;                 // "2026-10-30"
    availableServices: string[];     // Sorted list of canonical service names
    availableRegions: string[];      // Sorted list of regions
  };
}
```

### Design Note: `fleetServices` vs `services`
When a user filters to a single service (such as `service=reports`), `buildUsageDashboard` still computes per-service rollups over `dateAndSearchRecords` first. That achieves two things:
1. The **fleet median unit cost** (`$/1M requests`) remains accurate instead of collapsing to the selected service's own cost, so `reports` remains flagged as `watch`.
2. `fleetServices` keeps all 8 rows populated in the **Service Inspection Scorecard** so the user can switch between services in one click without resetting filters first.
