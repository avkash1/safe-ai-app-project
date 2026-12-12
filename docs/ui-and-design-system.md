# UI & Design System

The interface is designed around a **warm archival paper + slate ink** editorial operations aesthetic rather than a dark-mode neon template.

## Color Tokens (`src/app/globals.css`)

| Token | Hex | Role |
| --- | --- | --- |
| `--paper` | `#F4F1EA` | Page canvas background |
| `--surface` | `#FCFBF8` | Elevated card and table surface |
| `--surface-muted` | `#ECE7DC` | Table headers and subtle wells |
| `--border` | `#DCD5C7` | 1px card and divider hairlines |
| `--ink` | `#181B1F` | Primary text |
| `--ink-muted` | `#5B616A` | Secondary labels and axis ticks |
| `--accent` | `#1D4D4F` | Deep pine-teal primary interactive accent |
| `--danger` / `--danger-soft` | `#C83E2B` / `#FBEAE7` | `Action needed` / critical signals and negative cost badges |
| `--warn` / `--warn-soft` | `#B56510` / `#FDF2E2` | `Watch` / latency & null-telemetry indicators |
| `--ok` / `--ok-soft` | `#236947` / `#E6F2EB` | `Healthy` status and triaged confirmations |

## Typography

- **Sans (`--font-sans`)**: `"Segoe UI", "Inter", "SF Pro Text", -apple-system, BlinkMacSystemFont, system-ui, sans-serif`
- **Mono (`--font-mono`)**: `"Cascadia Mono", "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace`
- All metrics, percentages, latencies, counts, and dollar figures apply `.tabular-nums` (`font-variant-numeric: tabular-nums`) so columns align cleanly.

## Component Overview

### `src/components/MorningDashboard.tsx`
Client orchestrator hydrated with SSR `initialData` and backed by `GET /api/usage`:

- **Masthead**: Shows active date bounds, a clickable **Data Hygiene Pill** (`6 data rough edges handled` that jumps to the Audit tab), and a live **Morning Triage Counter** (`triagedCount / insights.length`).
- **Automated Inspection Banner**: Renders `data.insights` with:
  - `Inspect <service>` button (toggles the service filter)
  - `Mark triaged` / `Triaged (Undo)` toggle
  - `Copy handoff` button (copies a formatted escalation message to `navigator.clipboard`)
- **Triage Persistence (`useSyncExternalStore`)**: Triage checkboxes are stored in `localStorage` under `"morning-ops-triaged-v1"` via `useSyncExternalStore(subscribeTriage, getTriageSnapshot, getServerTriageSnapshot)`. Using `useSyncExternalStore` avoids SSR hydration mismatches and complies with React 19's `react-hooks/set-state-in-effect` ESLint rule.
- **Filter Strip**:
  - Service pill bar (`All services (8)` + individual service pills with live status dots)
  - Date range presets (`Full 30d`, `Last 7d`, `Oct 21-30 Surge`, `Oct 1-20 Baseline`) plus `<input type="date">` bounds
  - Debounced (`150ms`) search box matching service, region, date, or flags
- **Three Decision KPIs**: Reliability (Error Rate + recent percentage-point delta), Latency (Weighted p95 + peak callout + null exclusion badge), and Cloud Spend (Total USD + `$/1M req` + negative cost exclusion badge).
- **Service Inspection Scorecard**: Lists `data.fleetServices` with status pill, region, error rate, p95, unit cost, and an inline SVG `MiniSparkline`. Clicking any row isolates or resets that service filter.
- **Bottom Ledger**: Two tabs:
  1. `Daily Telemetry Ledger`: Client-sortable table (`date`, `requests`, `errorRate`, `p95_ms`, `cost_usd`) with per-row data flag badges.
  2. `Data Quality Audit & Notes`: Lists every `DataQualityIssue` with raw vs. resolved values, plus the **Assure Inspections & WAWM Shared Inbox** workflow note.

### `src/components/TrendChart.tsx`
Zero-dependency responsive SVG line chart (`viewBox="0 0 760 270"`):
- **Metric Switcher**: `Error %`, `p95 ms`, `Cost ($)`, `Requests`.
- **Null/Excluded Telemetry Gaps**: Line paths break across `null` entries (`buildSegments`) and draw a hollow circle marker at the baseline of the plot area so missing `p95_ms` or excluded `cost_usd` days are visually explicit.
- **Single-Service Baseline**: When viewing one service (`series.length === 1` with `>= 6` valid points), renders a dashed early-baseline reference line (`first 60%` average).
- **Interactive Crosshair**: Hovering any date column highlights all active service dots and displays a sorted date readout strip beneath the chart.
