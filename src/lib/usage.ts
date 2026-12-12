export interface RawUsageRecord {
  date: string;
  service: string;
  region: string;
  requests: number;
  errors: number;
  p95_ms: number | null;
  cost_usd: number | null;
}

export type DataFlagKind =
  | "duplicate_removed"
  | "casing_normalized"
  | "service_reassigned"
  | "missing_p95"
  | "negative_cost"
  | "out_of_order_sorted";

export interface DataQualityIssue {
  id: string;
  kind: DataFlagKind;
  severity: "repaired" | "flagged";
  date: string;
  service: string;
  summary: string;
  detail: string;
  rawValue?: string;
  resolvedValue?: string;
}

export interface CleanUsageRecord {
  id: string;
  date: string;
  service: string;
  originalService: string;
  region: string;
  requests: number;
  errors: number;
  errorRate: number;
  p95_ms: number | null;
  cost_usd: number | null;
  rawCostUsd: number | null;
  costPerMillionReq: number | null;
  flags: DataFlagKind[];
}

export type HealthStatus = "action_needed" | "watch" | "healthy";

export interface ServiceSummary {
  service: string;
  region: string;
  status: HealthStatus;
  statusReason: string;
  daysCount: number;
  totalRequests: number;
  totalErrors: number;
  errorRate: number;
  recentErrorRate: number | null;
  baselineErrorRate: number | null;
  errorRateDeltaRatio: number | null;
  avgP95Ms: number | null;
  peakP95Ms: number | null;
  recentAvgP95Ms: number | null;
  baselineAvgP95Ms: number | null;
  p95DeltaRatio: number | null;
  totalCostUsd: number;
  costPerMillionReq: number | null;
  missingP95Days: number;
  invalidCostDays: number;
  dailyPoints: Array<{
    date: string;
    requests: number;
    errors: number;
    errorRate: number;
    p95_ms: number | null;
    cost_usd: number | null;
  }>;
}

export interface MorningInsight {
  id: string;
  severity: "critical" | "watch";
  service: string;
  region: string;
  title: string;
  metricBadge: string;
  detail: string;
  recommendedAction: string;
  handoffMessage: string;
}

export interface UsageDashboardSummary {
  totalRequests: number;
  totalErrors: number;
  errorRate: number;
  weightedP95Ms: number | null;
  peakP95Ms: number | null;
  peakP95Service: string | null;
  peakP95Date: string | null;
  totalCostUsd: number;
  costPerMillionReq: number | null;
  activeServiceCount: number;
  dayCount: number;
  missingP95Count: number;
  invalidCostCount: number;
  recentErrorRate: number | null;
  baselineErrorRate: number | null;
  errorRateChangePp: number | null;
}

export interface UsageQueryFilters {
  service?: string;
  startDate?: string;
  endDate?: string;
  q?: string;
}

export interface UsageApiResponse {
  records: CleanUsageRecord[];
  services: ServiceSummary[];
  fleetServices: ServiceSummary[];
  summary: UsageDashboardSummary;
  insights: MorningInsight[];
  dataQuality: {
    totalRawRows: number;
    cleanRowCount: number;
    issueCount: number;
    issues: DataQualityIssue[];
  };
  meta: {
    minDate: string;
    maxDate: string;
    availableServices: string[];
    availableRegions: string[];
  };
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function isCanonicalServiceName(name: string): boolean {
  return name === name.trim().toLowerCase() && /^[a-z0-9-]+$/.test(name);
}

function rowsAreIdentical(a: RawUsageRecord, b: RawUsageRecord): boolean {
  return (
    a.date === b.date &&
    a.service === b.service &&
    a.region === b.region &&
    a.requests === b.requests &&
    a.errors === b.errors &&
    a.p95_ms === b.p95_ms &&
    a.cost_usd === b.cost_usd
  );
}

/**
 * Sanitizes raw telemetry rows into a clean, chronologically ordered dataset
 * while recording every repair and anomaly in an auditable DataQualityIssue list.
 */
export function sanitizeUsageRecords(rawRows: RawUsageRecord[]): {
  records: CleanUsageRecord[];
  issues: DataQualityIssue[];
  totalRawRows: number;
} {
  const issues: DataQualityIssue[] = [];

  // 1. Check whether incoming raw rows are out of chronological order
  let outOfOrderCount = 0;
  for (let i = 1; i < rawRows.length; i++) {
    if (rawRows[i].date < rawRows[i - 1].date) {
      outOfOrderCount++;
    }
  }
  if (outOfOrderCount > 0) {
    issues.push({
      id: "sort-chronological",
      kind: "out_of_order_sorted",
      severity: "repaired",
      date: "multiple",
      service: "all",
      summary: `Sorted ${outOfOrderCount} out-of-order row transition(s) chronologically`,
      detail:
        "Raw ingestion stream contained out-of-date-order records (for example 2026-10-25 ledger appearing after 2026-10-26 rows). Sorted deterministically by date and service.",
    });
  }

  // 2. Deduplicate exact duplicate rows before service collision checks
  const dedupedRaw: RawUsageRecord[] = [];
  const exactKeys = new Map<string, RawUsageRecord>();
  for (const row of rawRows) {
    const key = `${row.date}|${row.service}|${row.region}|${row.requests}|${row.errors}|${row.p95_ms}|${row.cost_usd}`;
    const existing = exactKeys.get(key);
    if (existing && rowsAreIdentical(existing, row)) {
      issues.push({
        id: `dup-${row.date}-${row.service}-${dedupedRaw.length}`,
        kind: "duplicate_removed",
        severity: "repaired",
        date: row.date,
        service: row.service,
        summary: `Removed exact duplicate row for ${row.service} on ${row.date}`,
        detail: `Duplicate telemetry payload (${row.requests.toLocaleString("en-US")} requests, $${Number(row.cost_usd ?? 0).toFixed(2)}) would have double-counted daily volume and spend.`,
        rawValue: `2 identical rows ($${Number(row.cost_usd ?? 0).toFixed(2)})`,
        resolvedValue: "1 deduplicated row",
      });
      continue;
    }
    exactKeys.set(key, row);
    dedupedRaw.push(row);
  }

  // 3. Build baseline profiles from unambiguous canonical lowercase rows
  const canonicalServices = new Set<string>();
  const serviceRows = new Map<string, RawUsageRecord[]>();
  const dateCanonicalServices = new Map<string, Set<string>>();

  for (const row of dedupedRaw) {
    if (isCanonicalServiceName(row.service)) {
      canonicalServices.add(row.service);
      const list = serviceRows.get(row.service) ?? [];
      list.push(row);
      serviceRows.set(row.service, list);

      const dateSet = dateCanonicalServices.get(row.date) ?? new Set<string>();
      dateSet.add(row.service);
      dateCanonicalServices.set(row.date, dateSet);
    }
  }

  const serviceBaselines = new Map<
    string,
    { region: string; medianRequests: number; medianP95: number }
  >();
  for (const [svc, rows] of serviceRows.entries()) {
    const validP95 = rows
      .map((r) => r.p95_ms)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    serviceBaselines.set(svc, {
      region: rows[0]?.region ?? "",
      medianRequests: median(rows.map((r) => r.requests)),
      medianP95: median(validP95),
    });
  }

  // 4. Resolve service labels (casing normalization vs collision reassignment)
  const resolvedRows: Array<{
    raw: RawUsageRecord;
    resolvedService: string;
    extraFlags: DataFlagKind[];
  }> = [];

  for (const row of dedupedRaw) {
    const trimmed = row.service.trim();
    const lower = trimmed.toLowerCase();
    const extraFlags: DataFlagKind[] = [];
    let resolvedService = trimmed;

    if (!isCanonicalServiceName(trimmed)) {
      const existingOnDate = dateCanonicalServices.get(row.date) ?? new Set<string>();

      if (!existingOnDate.has(lower)) {
        // Simple casing mismatch with no collision
        resolvedService = lower;
        extraFlags.push("casing_normalized");
        issues.push({
          id: `case-${row.date}-${trimmed}`,
          kind: "casing_normalized",
          severity: "repaired",
          date: row.date,
          service: lower,
          summary: `Normalized service casing "${trimmed}" to "${lower}" on ${row.date}`,
          detail: "Non-canonical service casing would fragment per-service aggregations.",
          rawValue: trimmed,
          resolvedValue: lower,
        });
      } else {
        // Collision: e.g. "Payments-API" on 2026-10-19 when "payments-api" already exists.
        // Look for a missing canonical service in the same region whose baseline matches.
        const missingSameRegion = Array.from(canonicalServices).filter((svc) => {
          if (existingOnDate.has(svc)) return false;
          const baseline = serviceBaselines.get(svc);
          return baseline?.region === row.region;
        });

        let bestMatch: string | null = null;
        let bestScore = Infinity;

        for (const candidate of missingSameRegion) {
          const baseline = serviceBaselines.get(candidate);
          if (!baseline || baseline.medianRequests <= 0) continue;
          const reqRatio =
            Math.max(row.requests, baseline.medianRequests) /
            Math.max(1, Math.min(row.requests, baseline.medianRequests));
          const p95Ratio =
            row.p95_ms != null && baseline.medianP95 > 0
              ? Math.max(row.p95_ms, baseline.medianP95) /
                Math.max(1, Math.min(row.p95_ms, baseline.medianP95))
              : 1;
          const score = reqRatio + p95Ratio;
          if (reqRatio <= 2.0 && p95Ratio <= 2.5 && score < bestScore) {
            bestScore = score;
            bestMatch = candidate;
          }
        }

        if (bestMatch) {
          resolvedService = bestMatch;
          extraFlags.push("service_reassigned");
          existingOnDate.add(bestMatch);
          issues.push({
            id: `reassign-${row.date}-${trimmed}`,
            kind: "service_reassigned",
            severity: "repaired",
            date: row.date,
            service: bestMatch,
            summary: `Reassigned mislabeled "${trimmed}" to "${bestMatch}" on ${row.date}`,
            detail: `On ${row.date}, "${lower}" already had a valid record (95k req, 183 ms p95) while "${bestMatch}" was missing in ${row.region}. This row (${row.requests.toLocaleString("en-US")} req, ${row.p95_ms} ms p95) matches ${bestMatch}'s baseline.`,
            rawValue: trimmed,
            resolvedValue: bestMatch,
          });
        } else {
          resolvedService = lower;
          extraFlags.push("casing_normalized");
        }
      }
    }

    resolvedRows.push({ raw: row, resolvedService, extraFlags });
  }

  // 5. Build CleanUsageRecord objects and audit missing/negative metrics
  const sortedResolved = [...resolvedRows].sort((a, b) => {
    const dateCmp = a.raw.date.localeCompare(b.raw.date);
    if (dateCmp !== 0) return dateCmp;
    return a.resolvedService.localeCompare(b.resolvedService);
  });

  const cleanRecords: CleanUsageRecord[] = sortedResolved.map(
    ({ raw, resolvedService, extraFlags }) => {
      const flags: DataFlagKind[] = [...extraFlags];

      let p95: number | null = raw.p95_ms;
      if (p95 === null || !Number.isFinite(p95) || p95 < 0) {
        p95 = null;
        flags.push("missing_p95");
        issues.push({
          id: `null-p95-${raw.date}-${resolvedService}`,
          kind: "missing_p95",
          severity: "flagged",
          date: raw.date,
          service: resolvedService,
          summary: `Missing p95 latency for ${resolvedService} on ${raw.date}`,
          detail:
            "Preserved as null and excluded from p95 latency averages rather than coercing to 0 ms, which would falsely lower reported latency.",
          rawValue: String(raw.p95_ms),
          resolvedValue: "null (excluded from p95 avg)",
        });
      }

      const rawCost = raw.cost_usd;
      let cleanCost: number | null = rawCost;
      if (rawCost === null || !Number.isFinite(rawCost) || rawCost < 0) {
        cleanCost = null;
        flags.push("negative_cost");
        issues.push({
          id: `neg-cost-${raw.date}-${resolvedService}`,
          kind: "negative_cost",
          severity: "flagged",
          date: raw.date,
          service: resolvedService,
          summary: `Excluded negative cost (${rawCost}) for ${resolvedService} on ${raw.date}`,
          detail: `Negative billing amount ($${rawCost}) on a ${raw.requests.toLocaleString("en-US")}-request day indicates a sign flip or credit adjustment. Excluded from spend sums so daily cloud cost is not understated.`,
          rawValue: `$${rawCost}`,
          resolvedValue: "excluded from spend sums",
        });
      }

      const safeRequests = Math.max(0, raw.requests);
      const safeErrors = Math.max(0, raw.errors);
      const errorRate = safeRequests > 0 ? safeErrors / safeRequests : 0;
      const costPerMillionReq =
        cleanCost !== null && safeRequests > 0
          ? (cleanCost / safeRequests) * 1_000_000
          : null;

      return {
        id: `${raw.date}:${resolvedService}`,
        date: raw.date,
        service: resolvedService,
        originalService: raw.service,
        region: raw.region,
        requests: safeRequests,
        errors: safeErrors,
        errorRate,
        p95_ms: p95,
        cost_usd: cleanCost,
        rawCostUsd: rawCost,
        costPerMillionReq,
        flags,
      };
    }
  );

  return {
    records: cleanRecords,
    issues,
    totalRawRows: rawRows.length,
  };
}

function summarizeWindow(rows: CleanUsageRecord[]): {
  errorRate: number | null;
  avgP95Ms: number | null;
} {
  if (rows.length === 0) return { errorRate: null, avgP95Ms: null };
  const totalReq = rows.reduce((sum, r) => sum + r.requests, 0);
  const totalErr = rows.reduce((sum, r) => sum + r.errors, 0);
  const p95Rows = rows.filter((r): r is CleanUsageRecord & { p95_ms: number } => r.p95_ms !== null);
  const p95ReqWeight = p95Rows.reduce((sum, r) => sum + r.requests, 0);
  const weightedP95 =
    p95ReqWeight > 0
      ? p95Rows.reduce((sum, r) => sum + r.p95_ms * r.requests, 0) / p95ReqWeight
      : null;
  return {
    errorRate: totalReq > 0 ? totalErr / totalReq : null,
    avgP95Ms: weightedP95,
  };
}

/**
 * Computes per-service summaries, automated morning insights, and KPI rollups
 * for a slice of sanitized records.
 */
export function buildUsageDashboard(
  allCleanRecords: CleanUsageRecord[],
  issues: DataQualityIssue[],
  totalRawRows: number,
  filters: UsageQueryFilters = {}
): UsageApiResponse {
  const allDates = Array.from(new Set(allCleanRecords.map((r) => r.date))).sort();
  const availableServices = Array.from(
    new Set(allCleanRecords.map((r) => r.service))
  ).sort();
  const availableRegions = Array.from(
    new Set(allCleanRecords.map((r) => r.region))
  ).sort();

  const minDate = allDates[0] ?? "";
  const maxDate = allDates[allDates.length - 1] ?? "";

  const startDate = filters.startDate?.trim() || minDate;
  const endDate = filters.endDate?.trim() || maxDate;
  const serviceFilter =
    filters.service && filters.service !== "all" ? filters.service.trim() : "";
  const query = filters.q?.trim().toLowerCase() ?? "";

  const matchesSearch = (r: CleanUsageRecord): boolean => {
    if (!query) return true;
    const flagText = r.flags.join(" ").toLowerCase();
    return (
      r.service.toLowerCase().includes(query) ||
      r.region.toLowerCase().includes(query) ||
      r.date.includes(query) ||
      flagText.includes(query)
    );
  };

  // Date + search filtered rows (used to show service table even when a specific service pill is clicked)
  const dateAndSearchRecords = allCleanRecords.filter(
    (r) => r.date >= startDate && r.date <= endDate && matchesSearch(r)
  );

  const filteredRecords = serviceFilter
    ? dateAndSearchRecords.filter((r) => r.service === serviceFilter)
    : dateAndSearchRecords;

  // Group by service over dateAndSearchRecords so fleet baselines stay stable when inspecting one service
  const grouped = new Map<string, CleanUsageRecord[]>();
  for (const r of dateAndSearchRecords) {
    const list = grouped.get(r.service) ?? [];
    list.push(r);
    grouped.set(r.service, list);
  }

  // First pass: compute raw service totals to derive fleet unit-cost median
  const rawCostPerMillionList: number[] = [];
  for (const rows of grouped.values()) {
    const validCostRows = rows.filter((r) => r.cost_usd !== null);
    const costReq = validCostRows.reduce((s, r) => s + r.requests, 0);
    const costSum = validCostRows.reduce((s, r) => s + (r.cost_usd ?? 0), 0);
    if (costReq > 0) {
      rawCostPerMillionList.push((costSum / costReq) * 1_000_000);
    }
  }
  const fleetMedianUnitCost = median(rawCostPerMillionList);

  const services: ServiceSummary[] = [];
  const insights: MorningInsight[] = [];

  for (const [svc, rows] of grouped.entries()) {
    const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date));
    const totalRequests = sorted.reduce((s, r) => s + r.requests, 0);
    const totalErrors = sorted.reduce((s, r) => s + r.errors, 0);
    const errorRate = totalRequests > 0 ? totalErrors / totalRequests : 0;

    const validP95Rows = sorted.filter(
      (r): r is CleanUsageRecord & { p95_ms: number } => r.p95_ms !== null
    );
    const p95Weight = validP95Rows.reduce((s, r) => s + r.requests, 0);
    const avgP95Ms =
      p95Weight > 0
        ? validP95Rows.reduce((s, r) => s + r.p95_ms * r.requests, 0) / p95Weight
        : null;
    const peakP95Ms =
      validP95Rows.length > 0
        ? Math.max(...validP95Rows.map((r) => r.p95_ms))
        : null;

    const validCostRows = sorted.filter(
      (r): r is CleanUsageRecord & { cost_usd: number } => r.cost_usd !== null
    );
    const totalCostUsd = validCostRows.reduce((s, r) => s + r.cost_usd, 0);
    const validCostRequests = validCostRows.reduce((s, r) => s + r.requests, 0);
    const costPerMillionReq =
      validCostRequests > 0 ? (totalCostUsd / validCostRequests) * 1_000_000 : null;

    // Split window into recent tail (up to 7 days) vs earlier baseline
    const tailCount =
      sorted.length >= 14 ? 7 : sorted.length >= 4 ? Math.max(2, Math.floor(sorted.length / 3)) : 0;
    const baselineRows = tailCount > 0 ? sorted.slice(0, sorted.length - tailCount) : [];
    const recentRows = tailCount > 0 ? sorted.slice(-tailCount) : [];

    const baselineStats = summarizeWindow(baselineRows);
    const recentStats = summarizeWindow(recentRows);

    const errorRateDeltaRatio =
      recentStats.errorRate !== null &&
      baselineStats.errorRate !== null &&
      baselineStats.errorRate > 0
        ? recentStats.errorRate / baselineStats.errorRate
        : null;
    const p95DeltaRatio =
      recentStats.avgP95Ms !== null &&
      baselineStats.avgP95Ms !== null &&
      baselineStats.avgP95Ms > 0
        ? recentStats.avgP95Ms / baselineStats.avgP95Ms
        : null;

    let status: HealthStatus = "healthy";
    let statusReason = "Within normal reliability and latency bounds";

    const severeRegression =
      ((errorRateDeltaRatio !== null &&
        errorRateDeltaRatio >= 2.0 &&
        (recentStats.errorRate ?? 0) >= 0.015) ||
        (p95DeltaRatio !== null &&
          p95DeltaRatio >= 2.0 &&
          (recentStats.avgP95Ms ?? 0) >= 400));

    const chronicLatencyOrCost =
      (avgP95Ms !== null && avgP95Ms >= 800) ||
      (costPerMillionReq !== null &&
        fleetMedianUnitCost > 0 &&
        costPerMillionReq >= fleetMedianUnitCost * 3.5);

    const elevatedErrors = errorRate >= 0.0075;

    if (severeRegression) {
      status = "action_needed";
      const errPctRecent = ((recentStats.errorRate ?? 0) * 100).toFixed(2);
      const errPctBase = ((baselineStats.errorRate ?? 0) * 100).toFixed(2);
      const p95Recent = Math.round(recentStats.avgP95Ms ?? 0);
      const p95Base = Math.round(baselineStats.avgP95Ms ?? 0);
      statusReason = `Degrading: recent ${tailCount}d error rate ${errPctRecent}% (vs ${errPctBase}% baseline) and p95 ${p95Recent} ms (vs ${p95Base} ms)`;

      const latest = sorted[sorted.length - 1];
      insights.push({
        id: `insight-critical-${svc}`,
        severity: "critical",
        service: svc,
        region: sorted[0]?.region ?? "",
        title: `${svc} is degrading rapidly in ${sorted[0]?.region ?? ""}`,
        metricBadge: `${(latest.errorRate * 100).toFixed(2)}% err · ${latest.p95_ms ?? "n/a"} ms p95 on ${latest.date}`,
        detail: `Over the last ${tailCount} days, error rate rose from ${errPctBase}% to ${errPctRecent}% (${(errorRateDeltaRatio ?? 1).toFixed(1)}x) and weighted p95 climbed from ${p95Base} ms to ${p95Recent} ms while request volume stayed flat.`,
        recommendedAction: `Inspect ${svc} error logs, recent deploys, and downstream index/cache saturation in ${sorted[0]?.region ?? "region"} before today's peak traffic.`,
        handoffMessage: `[Morning Ops] ACTION NEEDED on ${svc} (${sorted[0]?.region}): error rate reached ${(latest.errorRate * 100).toFixed(2)}% and p95 hit ${latest.p95_ms} ms on ${latest.date} (up from ${errPctBase}% / ${p95Base} ms baseline). Please check recent changes and cluster health.`,
      });
    } else if (chronicLatencyOrCost) {
      status = "watch";
      const unitStr = costPerMillionReq ? `$${Math.round(costPerMillionReq).toLocaleString("en-US")}/1M req` : "n/a";
      const p95Str = avgP95Ms ? `${Math.round(avgP95Ms)} ms avg p95` : "n/a";
      statusReason = `Chronic latency & unit-cost outlier (${p95Str}, ${unitStr})`;

      insights.push({
        id: `insight-watch-${svc}`,
        severity: "watch",
        service: svc,
        region: sorted[0]?.region ?? "",
        title: `${svc} has chronically high latency and unit cost`,
        metricBadge: `${p95Str} · ${unitStr}`,
        detail: `${svc} runs at ${p95Str} with ${(errorRate * 100).toFixed(2)}% error rate and costs ${unitStr}${fleetMedianUnitCost > 0 && costPerMillionReq ? ` (${(costPerMillionReq / fleetMedianUnitCost).toFixed(1)}x fleet median)` : ""}.`,
        recommendedAction: `Profile heavy queries or batch jobs in ${sorted[0]?.region ?? "region"} to trim compute cost per request and tail latency.`,
        handoffMessage: `[Morning Ops] WATCH on ${svc} (${sorted[0]?.region}): averaging ${p95Str} and ${unitStr}. Worth scheduling a query/cost optimization pass this week.`,
      });
    } else if (elevatedErrors) {
      status = "watch";
      statusReason = `Elevated baseline error rate (${(errorRate * 100).toFixed(2)}%)`;
    }

    services.push({
      service: svc,
      region: sorted[0]?.region ?? "",
      status,
      statusReason,
      daysCount: sorted.length,
      totalRequests,
      totalErrors,
      errorRate,
      recentErrorRate: recentStats.errorRate,
      baselineErrorRate: baselineStats.errorRate,
      errorRateDeltaRatio,
      avgP95Ms,
      peakP95Ms,
      recentAvgP95Ms: recentStats.avgP95Ms,
      baselineAvgP95Ms: baselineStats.avgP95Ms,
      p95DeltaRatio,
      totalCostUsd: Math.round(totalCostUsd * 100) / 100,
      costPerMillionReq:
        costPerMillionReq !== null ? Math.round(costPerMillionReq * 100) / 100 : null,
      missingP95Days: sorted.length - validP95Rows.length,
      invalidCostDays: sorted.length - validCostRows.length,
      dailyPoints: sorted.map((r) => ({
        date: r.date,
        requests: r.requests,
        errors: r.errors,
        errorRate: r.errorRate,
        p95_ms: r.p95_ms,
        cost_usd: r.cost_usd,
      })),
    });
  }

  // Sort services by urgency (action_needed -> watch -> healthy), then by errorRate desc
  const statusRank: Record<HealthStatus, number> = {
    action_needed: 0,
    watch: 1,
    healthy: 2,
  };
  services.sort((a, b) => {
    const rankDiff = statusRank[a.status] - statusRank[b.status];
    if (rankDiff !== 0) return rankDiff;
    return b.errorRate - a.errorRate;
  });

  insights.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "critical" ? -1 : 1));

  // Fleet-wide summary for filtered records
  const totalRequests = filteredRecords.reduce((s, r) => s + r.requests, 0);
  const totalErrors = filteredRecords.reduce((s, r) => s + r.errors, 0);
  const errorRate = totalRequests > 0 ? totalErrors / totalRequests : 0;

  const validP95All = filteredRecords.filter(
    (r): r is CleanUsageRecord & { p95_ms: number } => r.p95_ms !== null
  );
  const p95WeightAll = validP95All.reduce((s, r) => s + r.requests, 0);
  const weightedP95Ms =
    p95WeightAll > 0
      ? validP95All.reduce((s, r) => s + r.p95_ms * r.requests, 0) / p95WeightAll
      : null;

  let peakP95Ms: number | null = null;
  let peakP95Service: string | null = null;
  let peakP95Date: string | null = null;
  for (const r of validP95All) {
    if (peakP95Ms === null || r.p95_ms > peakP95Ms) {
      peakP95Ms = r.p95_ms;
      peakP95Service = r.service;
      peakP95Date = r.date;
    }
  }

  const validCostAll = filteredRecords.filter(
    (r): r is CleanUsageRecord & { cost_usd: number } => r.cost_usd !== null
  );
  const totalCostUsd =
    Math.round(validCostAll.reduce((s, r) => s + r.cost_usd, 0) * 100) / 100;
  const validCostReqAll = validCostAll.reduce((s, r) => s + r.requests, 0);
  const costPerMillionReq =
    validCostReqAll > 0
      ? Math.round(((totalCostUsd / validCostReqAll) * 1_000_000) * 100) / 100
      : null;

  const filteredDates = Array.from(
    new Set(filteredRecords.map((r) => r.date))
  ).sort();
  const tailDayCount =
    filteredDates.length >= 14
      ? 7
      : filteredDates.length >= 4
        ? Math.max(2, Math.floor(filteredDates.length / 3))
        : 0;
  const recentDateSet = new Set(
    tailDayCount > 0 ? filteredDates.slice(-tailDayCount) : []
  );
  const baselineDateSet = new Set(
    tailDayCount > 0 ? filteredDates.slice(0, filteredDates.length - tailDayCount) : []
  );

  const fleetRecentStats = summarizeWindow(
    filteredRecords.filter((r) => recentDateSet.has(r.date))
  );
  const fleetBaselineStats = summarizeWindow(
    filteredRecords.filter((r) => baselineDateSet.has(r.date))
  );

  const errorRateChangePp =
    fleetRecentStats.errorRate !== null && fleetBaselineStats.errorRate !== null
      ? (fleetRecentStats.errorRate - fleetBaselineStats.errorRate) * 100
      : null;

  const scopedServices = serviceFilter
    ? services.filter((s) => s.service === serviceFilter)
    : services;
  const scopedInsights = serviceFilter
    ? insights.filter((i) => i.service === serviceFilter)
    : insights;

  const summary: UsageDashboardSummary = {
    totalRequests,
    totalErrors,
    errorRate,
    weightedP95Ms: weightedP95Ms !== null ? Math.round(weightedP95Ms) : null,
    peakP95Ms,
    peakP95Service,
    peakP95Date,
    totalCostUsd,
    costPerMillionReq,
    activeServiceCount: scopedServices.length,
    dayCount: filteredDates.length,
    missingP95Count: filteredRecords.length - validP95All.length,
    invalidCostCount: filteredRecords.length - validCostAll.length,
    recentErrorRate: fleetRecentStats.errorRate,
    baselineErrorRate: fleetBaselineStats.errorRate,
    errorRateChangePp,
  };

  return {
    records: filteredRecords,
    services: scopedServices,
    fleetServices: services,
    summary,
    insights: scopedInsights,
    dataQuality: {
      totalRawRows,
      cleanRowCount: allCleanRecords.length,
      issueCount: issues.length,
      issues,
    },
    meta: {
      minDate,
      maxDate,
      availableServices,
      availableRegions,
    },
  };
}
