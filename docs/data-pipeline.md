# Data Pipeline & Anomaly Handling

All data cleaning, aggregation, and automated anomaly detection live as pure TypeScript functions in `src/lib/usage.ts`.

## Input Dataset (`src/data/usage-raw.json`)

The raw file contains **241 rows** spanning **30 days** (`2026-10-01` through `2026-10-30`) across **8 canonical services** and **4 regions**:

| Service | Region | Typical Weekday Profile |
| --- | --- | --- |
| `web-gateway` | `ap-south-1` | ~560k-677k req, ~41-52 ms p95, ~0.10% error rate |
| `notifications` | `ap-south-1` | ~364k-432k req, ~56-68 ms p95, ~0.31% error rate |
| `search` | `ap-southeast-1` | ~234k-285k req, baseline ~221-272 ms p95; degrades Oct 21-30 |
| `auth-api` | `ap-south-1` | ~162k-197k req, ~86-109 ms p95, ~0.21% error rate |
| `payments-api` | `ap-south-1` | ~83k-99k req, ~162-204 ms p95, ~0.41% error rate |
| `ledger` | `ap-south-1` | ~63k-76k req, ~136-171 ms p95, ~0.20% error rate |
| `media-resize` | `us-east-1` | ~50k-60k req, ~379-481 ms p95, ~0.80% error rate |
| `reports` | `eu-west-1` | ~11k-13k req, ~810-1,032 ms p95, ~0.95% error rate, ~$4,547/1M req |

Weekend traffic (`Oct 3-4`, `Oct 10-11`, `Oct 17-18`, `Oct 24-25`) drops ~40-45% across all services.

## Step-by-Step Sanitization (`sanitizeUsageRecords`)

`sanitizeUsageRecords(rawRows)` runs a 5-step pipeline and returns `{ records, issues, totalRawRows }`:

1. **Out-of-order audit**: Scans incoming rows for `rawRows[i].date < rawRows[i - 1].date` (catches `2026-10-25 ledger` appearing after `2026-10-26 payments-api`) and logs an `out_of_order_sorted` issue.
2. **Exact duplicate removal**: Deduplicates rows with identical `(date, service, region, requests, errors, p95_ms, cost_usd)`. On `2026-10-12`, `payments-api` appears twice identically (`92,895` req, `$92.04`). The duplicate is dropped (`241 -> 240` rows) and logged as `duplicate_removed`.
3. **Canonical baseline profiling**: Computes per-service `region`, `medianRequests`, and `medianP95` from unambiguous lowercase rows (`^[a-z0-9-]+$`).
4. **Casing normalization vs. collision reassignment**:
   - If a non-canonical service name lowercases to a service *not* yet present on that `date`, it is normalized to lowercase and tagged `casing_normalized`.
   - If the lowercased name *collides* with an existing row on that `date` (specifically `"Payments-API"` on `2026-10-19`, where `payments-api` already has `95,398` req / `183 ms` p95), the sanitizer looks for canonical services missing on that `date` in the same `region`. When one candidate matches within `reqRatio <= 2.0` and `p95Ratio <= 2.5` (`web-gateway` in `ap-south-1` was missing on `2026-10-19`, and `588,035` req / `46 ms` p95 matches `web-gateway`'s baseline), the row is reassigned to `web-gateway` and logged as `service_reassigned`.
5. **Chronological sort & invalid metric handling**:
   - Sorts rows by `(date asc, service asc)`.
   - **Null or negative `p95_ms`** (`2026-10-05 media-resize` and `2026-10-15 auth-api`): Preserved as `p95_ms: null` and flagged `missing_p95`. Never coerced to `0`.
   - **Null or negative `cost_usd`** (`2026-10-09 search` at `-$130.28`): Set to `cost_usd: null`, preserves `rawCostUsd: -130.28`, and flagged `negative_cost`.

In total, `sanitizeUsageRecords` produces **6 `DataQualityIssue` entries** for the included dataset (1 out-of-order notice, 1 duplicate removed, 1 service reassigned, 2 null p95 flags, and 1 negative cost flag).

## Metric Calculations (`buildUsageDashboard`)

- **Error Rate**: `totalErrors / totalRequests`
- **Weighted p95 Latency**: Request-weighted average across rows where `p95_ms !== null`:
  `sum(p95_ms * requests) / sum(requests for valid p95 rows)`
- **Cost per 1M Requests**: `(totalCostUsd / validCostRequests) * 1_000_000`, excluding rows where `cost_usd === null`.
- **Recent vs. Baseline Split**:
  - When a service has `>= 14` days in the active window, `tailCount = 7` (last 7 days vs. earlier days).
  - When `4 <= days < 14`, `tailCount = max(2, floor(days / 3))`.
  - When `< 4` days, baseline comparison is omitted (`null`).

## Automated Health Status & Insights

Each service in `fleetServices` receives a `HealthStatus`:

| Status | Trigger Rule | Insights Banner? | Example in Dataset |
| --- | --- | --- | --- |
| `action_needed` | `(errorRateDeltaRatio >= 2.0 && recentErrorRate >= 0.015)` OR `(p95DeltaRatio >= 2.0 && recentAvgP95Ms >= 400)` | Yes (`critical`) | `search` (error rate rose from `0.61%` to `2.57%` over last 7d, peaking at `3.59%` on Oct 30; p95 reached `1,389 ms`) |
| `watch` (outlier) | `avgP95Ms >= 800` OR `costPerMillionReq >= fleetMedianUnitCost * 3.5` | Yes (`watch`) | `reports` (`948 ms` weighted p95, `$4,547 / 1M` req) |
| `watch` (elevated) | `errorRate >= 0.0075` (`0.75%`) without severe regression | Scorecard badge only | `media-resize` (~`0.80%` baseline error rate) |
| `healthy` | Otherwise | No | `web-gateway`, `auth-api`, `payments-api`, `notifications`, `ledger` |

Services are sorted by urgency (`action_needed` -> `watch` -> `healthy`), then descending `errorRate`.
