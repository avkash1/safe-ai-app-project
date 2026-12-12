"use client";

import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  DataFlagKind,
  HealthStatus,
  ServiceSummary,
  UsageApiResponse,
} from "@/lib/usage";
import { TrendChart } from "./TrendChart";

interface MorningDashboardProps {
  initialData: UsageApiResponse;
}

type LedgerTab = "telemetry" | "audit";
type SortField = "date" | "requests" | "errorRate" | "p95_ms" | "cost_usd";

const FLAG_LABELS: Record<DataFlagKind, { label: string; tone: string }> = {
  duplicate_removed: {
    label: "Deduped",
    tone: "bg-[#E4EEEE] text-[#1D4D4F]",
  },
  casing_normalized: {
    label: "Case fixed",
    tone: "bg-[#E4EEEE] text-[#1D4D4F]",
  },
  service_reassigned: {
    label: "Relabeled from Payments-API",
    tone: "bg-[#E4EEEE] text-[#1D4D4F]",
  },
  missing_p95: {
    label: "Null p95",
    tone: "bg-[#FDF2E2] text-[#B56510]",
  },
  negative_cost: {
    label: "Neg cost excluded",
    tone: "bg-[#FBEAE7] text-[#C83E2B]",
  },
  out_of_order_sorted: {
    label: "Sorted",
    tone: "bg-[#E4EEEE] text-[#1D4D4F]",
  },
};

const STATUS_BADGE: Record<
  HealthStatus,
  { label: string; dot: string; pill: string }
> = {
  action_needed: {
    label: "Action needed",
    dot: "bg-[#C83E2B]",
    pill: "bg-[#FBEAE7] text-[#C83E2B] border-[#EABAB3]",
  },
  watch: {
    label: "Watch",
    dot: "bg-[#B56510]",
    pill: "bg-[#FDF2E2] text-[#B56510] border-[#EAD0A8]",
  },
  healthy: {
    label: "Healthy",
    dot: "bg-[#236947]",
    pill: "bg-[#E6F2EB] text-[#236947] border-[#B9DEC7]",
  },
};

function MiniSparkline({
  points,
  status,
}: {
  points: ServiceSummary["dailyPoints"];
  status: HealthStatus;
}) {
  const values = points.map((p) => p.errorRate);
  if (values.length < 2) return null;
  const max = Math.max(...values, 0.005);
  const w = 68;
  const h = 20;
  const coords = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
      const y = h - 2 - (v / max) * (h - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const stroke =
    status === "action_needed"
      ? "#C83E2B"
      : status === "watch"
        ? "#B56510"
        : "#236947";

  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords}
      />
    </svg>
  );
}

const TRIAGE_STORAGE_KEY = "morning-ops-triaged-v1";
const triageListeners = new Set<() => void>();

function subscribeTriage(listener: () => void): () => void {
  triageListeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === TRIAGE_STORAGE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    triageListeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function getTriageSnapshot(): string {
  try {
    return window.localStorage.getItem(TRIAGE_STORAGE_KEY) ?? "{}";
  } catch {
    return "{}";
  }
}

function getServerTriageSnapshot(): string {
  return "{}";
}

export function MorningDashboard({ initialData }: MorningDashboardProps) {
  const [data, setData] = useState<UsageApiResponse>(initialData);
  const [service, setService] = useState<string>("all");
  const [startDate, setStartDate] = useState<string>(initialData.meta.minDate);
  const [endDate, setEndDate] = useState<string>(initialData.meta.maxDate);
  const [searchInput, setSearchInput] = useState<string>("");
  const [debouncedQuery, setDebouncedQuery] = useState<string>("");
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<LedgerTab>("telemetry");
  const [sortField, setSortField] = useState<SortField>("date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const triageJson = useSyncExternalStore(
    subscribeTriage,
    getTriageSnapshot,
    getServerTriageSnapshot
  );
  const triagedIds = useMemo<Record<string, boolean>>(() => {
    try {
      return JSON.parse(triageJson) as Record<string, boolean>;
    } catch {
      return {};
    }
  }, [triageJson]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const ledgerRef = useRef<HTMLDivElement | null>(null);
  const isInitialRender = useRef(true);

  // Debounce search query slightly so typing stays crisp
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput);
    }, 500);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Fetch filtered dashboard payload from GET /api/usage
  useEffect(() => {
    if (isInitialRender.current) {
      isInitialRender.current = false;
      return;
    }

    const controller = new AbortController();
    const params = new URLSearchParams();
    if (service !== "all") params.set("service", service);
    if (startDate) params.set("startDate", startDate);
    if (endDate) params.set("endDate", endDate);
    if (debouncedQuery.trim()) params.set("q", debouncedQuery.trim());

    setIsLoading(true);
    setFetchError(null);

    fetch(`/api/usage?${params.toString()}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`API returned status ${res.status}`);
        }
        return (await res.json()) as UsageApiResponse;
      })
      .then((payload) => {
        setData(payload);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setFetchError(
          err instanceof Error ? err.message : "Failed to load telemetry"
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => controller.abort();
  }, [service, startDate, endDate, debouncedQuery]);

  const toggleTriaged = (id: string) => {
    const next = { ...triagedIds, [id]: !triagedIds[id] };
    try {
      window.localStorage.setItem(TRIAGE_STORAGE_KEY, JSON.stringify(next));
      triageListeners.forEach((listener) => listener());
    } catch {
      // Ignore storage errors
    }
  };

  const handleCopyHandoff = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === id ? null : cur));
      }, 2000);
    } catch {
      setCopiedId(null);
    }
  };

  const resetFilters = () => {
    setService("all");
    setStartDate(data.meta.minDate);
    setEndDate(data.meta.maxDate);
    setSearchInput("");
    setDebouncedQuery("");
  };

  const isFiltered =
    service !== "all" ||
    startDate !== data.meta.minDate ||
    endDate !== data.meta.maxDate ||
    searchInput.trim() !== "";

  const sortedRecords = useMemo(() => {
    const copy = [...data.records];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortField === "date") {
        cmp = a.date.localeCompare(b.date) || a.service.localeCompare(b.service);
      } else {
        const av = a[sortField] ?? -1;
        const bv = b[sortField] ?? -1;
        cmp = av - bv;
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
    return copy;
  }, [data.records, sortField, sortDir]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("desc");
    }
  };

  const statusByService = useMemo(() => {
    const map = new Map<string, HealthStatus>();
    for (const svc of data.fleetServices) {
      map.set(svc.service, svc.status);
    }
    return map;
  }, [data.fleetServices]);

  const triagedCount = initialData.insights.filter(
    (ins) => triagedIds[ins.id]
  ).length;

  const openAuditTab = () => {
    setActiveTab("audit");
    ledgerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="min-h-screen bg-[#F4F1EA] text-[#181B1F]">
      {/* Top Masthead */}
      <header className="border-b border-[#DCD5C7] bg-[#FCFBF8]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-2.5 w-2.5 rounded-full bg-[#1D4D4F]" />
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#5B616A]">
                Operations Morning Brief
              </span>
              <span className="rounded bg-[#ECE7DC] px-1.5 py-0.5 font-mono text-[11px] text-[#5B616A]">
                {data.meta.minDate} to {data.meta.maxDate}
              </span>
            </div>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-[#181B1F] sm:text-2xl">
              Service Health &amp; Spend Decision Ledger
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openAuditTab}
              className="inline-flex items-center gap-2 rounded-lg border border-[#EAD0A8] bg-[#FDF2E2] px-3 py-1.5 text-xs font-medium text-[#8C4D09] transition-colors hover:bg-[#F9E7CA]"
            >
              <span className="h-2 w-2 rounded-full bg-[#B56510]" />
              <span className="tabular-nums">
                {data.dataQuality.issueCount} data rough edges handled
              </span>
            </button>

            <div className="inline-flex items-center gap-2 rounded-lg border border-[#DCD5C7] bg-[#F4F1EA] px-3 py-1.5 text-xs font-medium text-[#181B1F]">
              <span className="text-[#5B616A]">Morning triage:</span>
              <span className="font-mono font-semibold tabular-nums text-[#1D4D4F]">
                {triagedCount}/{initialData.insights.length}
              </span>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6">
        {/* Auto-Detected Morning Findings */}
        {data.insights.length > 0 && (
          <section aria-label="Automated morning inspection findings">
            <div className="grid gap-3 md:grid-cols-2">
              {data.insights.map((insight) => {
                const isCritical = insight.severity === "critical";
                const isTriaged = Boolean(triagedIds[insight.id]);
                return (
                  <article
                    key={insight.id}
                    className={`rounded-xl border border-[#DCD5C7] bg-[#FCFBF8] p-4 border-l-4 transition-opacity ${
                      isCritical ? "border-l-[#C83E2B]" : "border-l-[#B56510]"
                    } ${isTriaged ? "opacity-70" : ""}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${
                            isCritical
                              ? "bg-[#FBEAE7] text-[#C83E2B]"
                              : "bg-[#FDF2E2] text-[#B56510]"
                          }`}
                        >
                          {isCritical ? "Action Needed" : "Watch"}
                        </span>
                        <span className="font-mono text-xs text-[#5B616A]">
                          {insight.region}
                        </span>
                      </div>
                      <span className="font-mono text-xs font-medium tabular-nums text-[#181B1F]">
                        {insight.metricBadge}
                      </span>
                    </div>

                    <h2 className="mt-2 text-sm font-semibold text-[#181B1F]">
                      {insight.title}
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-[#5B616A]">
                      {insight.detail}
                    </p>
                    <p className="mt-1.5 text-xs font-medium text-[#181B1F]">
                      Next step: {insight.recommendedAction}
                    </p>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setService(
                            service === insight.service ? "all" : insight.service
                          )
                        }
                        className="rounded-md bg-[#1D4D4F] px-2.5 py-1 text-xs font-medium text-[#FCFBF8] transition-colors hover:bg-[#143739]"
                      >
                        {service === insight.service
                          ? "Show all services"
                          : `Inspect ${insight.service}`}
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleTriaged(insight.id)}
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                          isTriaged
                            ? "border-[#B9DEC7] bg-[#E6F2EB] text-[#236947]"
                            : "border-[#DCD5C7] bg-[#F4F1EA] text-[#181B1F] hover:bg-[#ECE7DC]"
                        }`}
                      >
                        {isTriaged ? "Triaged (Undo)" : "Mark triaged"}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          handleCopyHandoff(insight.id, insight.handoffMessage)
                        }
                        className="rounded-md border border-[#DCD5C7] bg-[#FCFBF8] px-2.5 py-1 text-xs font-medium text-[#5B616A] transition-colors hover:bg-[#ECE7DC] hover:text-[#181B1F]"
                      >
                        {copiedId === insight.id
                          ? "Copied handoff note"
                          : "Copy handoff"}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* Filter & Control Strip */}
        <section
          aria-label="Filters"
          className="rounded-xl border border-[#DCD5C7] bg-[#FCFBF8] p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setService("all")}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  service === "all"
                    ? "bg-[#1D4D4F] text-[#FCFBF8]"
                    : "border border-[#DCD5C7] bg-[#F4F1EA] text-[#5B616A] hover:text-[#181B1F]"
                }`}
              >
                All services ({data.meta.availableServices.length})
              </button>
              {data.meta.availableServices.map((svc) => {
                const active = service === svc;
                const status = statusByService.get(svc) ?? "healthy";
                const dotColor = STATUS_BADGE[status].dot;
                return (
                  <button
                    key={svc}
                    type="button"
                    onClick={() => setService(active ? "all" : svc)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-mono text-xs transition-colors ${
                      active
                        ? "bg-[#1D4D4F] font-medium text-[#FCFBF8]"
                        : "border border-[#DCD5C7] bg-[#FCFBF8] text-[#181B1F] hover:bg-[#ECE7DC]"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        active ? "bg-[#FCFBF8]" : dotColor
                      }`}
                    />
                    {svc}
                  </button>
                );
              })}
            </div>

            {isFiltered && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs font-medium text-[#1D4D4F] underline underline-offset-2 hover:text-[#143739]"
              >
                Reset filters
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ECE7DC] pt-3">
            {/* Date presets + custom range */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[#5B616A]">Window:</span>
              <div className="flex flex-wrap items-center gap-1">
                {[
                  {
                    label: "Full 30d",
                    start: data.meta.minDate,
                    end: data.meta.maxDate,
                  },
                  {
                    label: "Last 7d",
                    start: "2026-10-24",
                    end: data.meta.maxDate,
                  },
                  {
                    label: "Oct 21-30 Surge",
                    start: "2026-10-21",
                    end: data.meta.maxDate,
                  },
                  {
                    label: "Oct 1-20 Baseline",
                    start: data.meta.minDate,
                    end: "2026-10-20",
                  },
                ].map((preset) => {
                  const active =
                    startDate === preset.start && endDate === preset.end;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setStartDate(preset.start);
                        setEndDate(preset.end);
                      }}
                      className={`rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                        active
                          ? "bg-[#ECE7DC] text-[#181B1F] ring-1 ring-[#C5BCA9]"
                          : "text-[#5B616A] hover:bg-[#F4F1EA] hover:text-[#181B1F]"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5 font-mono text-xs">
                <label className="sr-only" htmlFor="start-date">
                  Start date
                </label>
                <input
                  id="start-date"
                  type="date"
                  min={data.meta.minDate}
                  max={endDate || data.meta.maxDate}
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="rounded-md border border-[#DCD5C7] bg-[#F4F1EA] px-2 py-1 text-xs text-[#181B1F]"
                />
                <span className="text-[#5B616A]">to</span>
                <label className="sr-only" htmlFor="end-date">
                  End date
                </label>
                <input
                  id="end-date"
                  type="date"
                  min={startDate || data.meta.minDate}
                  max={data.meta.maxDate}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="rounded-md border border-[#DCD5C7] bg-[#F4F1EA] px-2 py-1 text-xs text-[#181B1F]"
                />
              </div>
            </div>

            {/* Search */}
            <div className="flex items-center gap-2">
              <label className="sr-only" htmlFor="telemetry-search">
                Search service, region, date, or flag
              </label>
              <input
                id="telemetry-search"
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search service, region, date, or flag..."
                className="w-64 rounded-lg border border-[#DCD5C7] bg-[#F4F1EA] px-3 py-1.5 text-xs text-[#181B1F] placeholder:text-[#787F89] focus:border-[#1D4D4F] focus:outline-none"
              />
              {isLoading && (
                <span className="font-mono text-[11px] text-[#5B616A]">
                  Updating...
                </span>
              )}
            </div>
          </div>

          {fetchError && (
            <div className="rounded-md border border-[#EABAB3] bg-[#FBEAE7] px-3 py-2 text-xs text-[#C83E2B]">
              Failed to refresh telemetry: {fetchError}
            </div>
          )}
        </section>

        {/* Three Decision KPIs */}
        <section
          aria-label="Key decision metrics"
          className="grid gap-4 md:grid-cols-3"
        >
          {/* KPI 1: Reliability */}
          <div className="rounded-xl border border-[#DCD5C7] bg-[#FCFBF8] p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#5B616A]">
                Reliability · Error Rate
              </span>
              {data.summary.errorRateChangePp !== null && (
                <span
                  className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums ${
                    data.summary.errorRateChangePp > 0.15
                      ? "bg-[#FBEAE7] text-[#C83E2B]"
                      : data.summary.errorRateChangePp < -0.05
                        ? "bg-[#E6F2EB] text-[#236947]"
                        : "bg-[#ECE7DC] text-[#5B616A]"
                  }`}
                >
                  {data.summary.errorRateChangePp >= 0 ? "+" : ""}
                  {data.summary.errorRateChangePp.toFixed(2)} pp recent
                </span>
              )}
            </div>
            <div className="mt-2 font-mono text-3xl font-semibold tracking-tight tabular-nums text-[#181B1F]">
              {(data.summary.errorRate * 100).toFixed(2)}%
            </div>
            <p className="mt-1.5 text-xs text-[#5B616A] tabular-nums">
              {data.summary.totalErrors.toLocaleString("en-US")} failed of{" "}
              {data.summary.totalRequests.toLocaleString("en-US")} requests across{" "}
              {data.summary.dayCount}d
            </p>
          </div>

          {/* KPI 2: Latency */}
          <div className="rounded-xl border border-[#DCD5C7] bg-[#FCFBF8] p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#5B616A]">
                Latency · Weighted p95
              </span>
              {data.summary.missingP95Count > 0 && (
                <span className="rounded-md bg-[#FDF2E2] px-2 py-0.5 font-mono text-[11px] font-medium text-[#B56510]">
                  {data.summary.missingP95Count} null excl.
                </span>
              )}
            </div>
            <div className="mt-2 font-mono text-3xl font-semibold tracking-tight tabular-nums text-[#181B1F]">
              {data.summary.weightedP95Ms !== null
                ? `${data.summary.weightedP95Ms.toLocaleString("en-US")} ms`
                : "n/a"}
            </div>
            <p className="mt-1.5 text-xs text-[#5B616A] tabular-nums">
              {data.summary.peakP95Ms !== null
                ? `Peak ${data.summary.peakP95Ms.toLocaleString("en-US")} ms (${data.summary.peakP95Service} on ${data.summary.peakP95Date})`
                : "No valid p95 telemetry in window"}
            </p>
          </div>

          {/* KPI 3: Spend & Unit Cost */}
          <div className="rounded-xl border border-[#DCD5C7] bg-[#FCFBF8] p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#5B616A]">
                Cloud Spend · Unit Cost
              </span>
              {data.summary.invalidCostCount > 0 && (
                <span className="rounded-md bg-[#FBEAE7] px-2 py-0.5 font-mono text-[11px] font-medium text-[#C83E2B]">
                  {data.summary.invalidCostCount} neg cost excl.
                </span>
              )}
            </div>
            <div className="mt-2 font-mono text-3xl font-semibold tracking-tight tabular-nums text-[#181B1F]">
              $
              {data.summary.totalCostUsd.toLocaleString("en-US", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </div>
            <p className="mt-1.5 text-xs text-[#5B616A] tabular-nums">
              {data.summary.costPerMillionReq !== null
                ? `$${data.summary.costPerMillionReq.toLocaleString("en-US", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })} per 1M requests (${data.summary.activeServiceCount} service${
                    data.summary.activeServiceCount === 1 ? "" : "s"
                  })`
                : "No valid cost telemetry in window"}
            </p>
          </div>
        </section>

        {/* Main 2-column workspace */}
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <TrendChart
              services={data.services}
              selectedService={service}
              onSelectService={(svc) => setService(svc)}
            />
          </div>

          {/* Service Inspection Scorecard */}
          <section
            aria-label="Service inspection scorecard"
            className="rounded-xl border border-[#DCD5C7] bg-[#FCFBF8] p-4 sm:p-5 lg:col-span-5"
          >
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm font-semibold uppercase tracking-wider text-[#5B616A]">
                  Service Inspection Scorecard
                </h2>
                <p className="mt-0.5 text-xs text-[#5B616A]">
                  Click a service to isolate its daily curve and ledger rows.
                </p>
              </div>
              {service !== "all" && (
                <button
                  type="button"
                  onClick={() => setService("all")}
                  className="rounded-md border border-[#DCD5C7] bg-[#F4F1EA] px-2 py-1 text-xs font-medium text-[#181B1F] hover:bg-[#ECE7DC]"
                >
                  All 8
                </button>
              )}
            </div>

            <div className="divide-y divide-[#ECE7DC]">
              {data.fleetServices.map((svc) => {
                const badge = STATUS_BADGE[svc.status];
                const isSelected = service === svc.service;
                return (
                  <button
                    key={svc.service}
                    type="button"
                    onClick={() =>
                      setService(isSelected ? "all" : svc.service)
                    }
                    className={`w-full text-left py-2.5 px-2.5 -mx-2.5 rounded-lg transition-colors flex items-center justify-between gap-3 ${
                      isSelected
                        ? "bg-[#E4EEEE]"
                        : "hover:bg-[#F4F1EA]"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${badge.dot}`}
                        />
                        <span className="truncate font-mono text-xs font-semibold text-[#181B1F]">
                          {svc.service}
                        </span>
                        <span
                          className={`hidden sm:inline-flex rounded border px-1.5 py-0.5 text-[10px] font-medium ${badge.pill}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 pl-4 font-mono text-[11px] tabular-nums text-[#5B616A]">
                        <span>{svc.region}</span>
                        <span>
                          err {(svc.errorRate * 100).toFixed(2)}%
                        </span>
                        <span>
                          p95{" "}
                          {svc.avgP95Ms !== null
                            ? `${Math.round(svc.avgP95Ms)}ms`
                            : "n/a"}
                        </span>
                        <span>
                          {svc.costPerMillionReq !== null
                            ? `$${Math.round(svc.costPerMillionReq)}/1M`
                            : "n/a"}
                        </span>
                      </div>
                    </div>

                    <MiniSparkline points={svc.dailyPoints} status={svc.status} />
                  </button>
                );
              })}

              {data.fleetServices.length === 0 && (
                <p className="py-6 text-center text-xs text-[#5B616A]">
                  No services match the current search and date filter.
                </p>
              )}
            </div>
          </section>
        </div>

        {/* Bottom Ledger & Data Quality Audit */}
        <section
          ref={ledgerRef}
          className="rounded-xl border border-[#DCD5C7] bg-[#FCFBF8]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCD5C7] px-4 py-3 sm:px-5">
            <div className="flex items-center gap-2" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "telemetry"}
                onClick={() => setActiveTab("telemetry")}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeTab === "telemetry"
                    ? "bg-[#1D4D4F] text-[#FCFBF8]"
                    : "text-[#5B616A] hover:bg-[#F4F1EA] hover:text-[#181B1F]"
                }`}
              >
                Daily Telemetry Ledger ({sortedRecords.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "audit"}
                onClick={() => setActiveTab("audit")}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeTab === "audit"
                    ? "bg-[#1D4D4F] text-[#FCFBF8]"
                    : "text-[#5B616A] hover:bg-[#F4F1EA] hover:text-[#181B1F]"
                }`}
              >
                Data Quality Audit ({data.dataQuality.issueCount}) &amp; Notes
              </button>
            </div>

            <span className="font-mono text-[11px] text-[#5B616A] tabular-nums">
              {data.dataQuality.cleanRowCount} sanitized rows from{" "}
              {data.dataQuality.totalRawRows} raw records
            </span>
          </div>

          {activeTab === "telemetry" ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#DCD5C7] bg-[#ECE7DC] font-mono text-[11px] uppercase tracking-wider text-[#5B616A]">
                    <th className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => handleSort("date")}
                        className="hover:text-[#181B1F]"
                      >
                        Date {sortField === "date" ? (sortDir === "desc" ? "↓" : "↑") : ""}
                      </button>
                    </th>
                    <th className="px-4 py-2.5">Service</th>
                    <th className="px-4 py-2.5">Region</th>
                    <th className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleSort("requests")}
                        className="hover:text-[#181B1F]"
                      >
                        Requests{" "}
                        {sortField === "requests" ? (sortDir === "desc" ? "↓" : "↑") : ""}
                      </button>
                    </th>
                    <th className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleSort("errorRate")}
                        className="hover:text-[#181B1F]"
                      >
                        Errors (%){" "}
                        {sortField === "errorRate" ? (sortDir === "desc" ? "↓" : "↑") : ""}
                      </button>
                    </th>
                    <th className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleSort("p95_ms")}
                        className="hover:text-[#181B1F]"
                      >
                        p95 (ms){" "}
                        {sortField === "p95_ms" ? (sortDir === "desc" ? "↓" : "↑") : ""}
                      </button>
                    </th>
                    <th className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleSort("cost_usd")}
                        className="hover:text-[#181B1F]"
                      >
                        Cost (USD){" "}
                        {sortField === "cost_usd" ? (sortDir === "desc" ? "↓" : "↑") : ""}
                      </button>
                    </th>
                    <th className="px-4 py-2.5">Data Flags</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE7DC]">
                  {sortedRecords.map((row) => {
                    const isHotError = row.errorRate >= 0.015;
                    return (
                      <tr
                        key={row.id}
                        className="hover:bg-[#F4F1EA]/80 transition-colors"
                      >
                        <td className="whitespace-nowrap px-4 py-2 font-mono tabular-nums text-[#181B1F]">
                          {row.date}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2 font-mono font-medium text-[#181B1F]">
                          {row.service}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2 font-mono text-[#5B616A]">
                          {row.region}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2 text-right font-mono tabular-nums text-[#181B1F]">
                          {row.requests.toLocaleString("en-US")}
                        </td>
                        <td
                          className={`whitespace-nowrap px-4 py-2 text-right font-mono tabular-nums ${
                            isHotError
                              ? "font-semibold text-[#C83E2B]"
                              : "text-[#181B1F]"
                          }`}
                        >
                          {row.errors.toLocaleString("en-US")} (
                          {(row.errorRate * 100).toFixed(2)}%)
                        </td>
                        <td className="whitespace-nowrap px-4 py-2 text-right font-mono tabular-nums">
                          {row.p95_ms !== null ? (
                            <span
                              className={
                                row.p95_ms >= 800
                                  ? "font-semibold text-[#B56510]"
                                  : "text-[#181B1F]"
                              }
                            >
                              {row.p95_ms.toLocaleString("en-US")}
                            </span>
                          ) : (
                            <span className="text-[#B56510]">null</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2 text-right font-mono tabular-nums">
                          {row.cost_usd !== null ? (
                            `$${row.cost_usd.toFixed(2)}`
                          ) : (
                            <span className="text-[#C83E2B]">
                              excl. (${row.rawCostUsd})
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2">
                          <div className="flex flex-wrap gap-1">
                            {row.flags.length === 0 ? (
                              <span className="text-[#8C8577]">clean</span>
                            ) : (
                              row.flags.map((flag) => {
                                const info = FLAG_LABELS[flag];
                                return (
                                  <span
                                    key={flag}
                                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${info.tone}`}
                                  >
                                    {info.label}
                                  </span>
                                );
                              })
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {sortedRecords.length === 0 && (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-4 py-8 text-center text-xs text-[#5B616A]"
                      >
                        No daily records match the current filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-4 sm:p-5 space-y-5">
              <div className="grid gap-3 md:grid-cols-2">
                {data.dataQuality.issues.map((issue) => (
                  <div
                    key={issue.id}
                    className="rounded-lg border border-[#DCD5C7] bg-[#F4F1EA] p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                          issue.severity === "repaired"
                            ? "bg-[#E4EEEE] text-[#1D4D4F]"
                            : "bg-[#FDF2E2] text-[#B56510]"
                        }`}
                      >
                        {issue.severity}
                      </span>
                      <span className="font-mono text-[11px] text-[#5B616A]">
                        {issue.date} · {issue.service}
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-xs font-semibold text-[#181B1F]">
                      {issue.summary}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-[#5B616A]">
                      {issue.detail}
                    </p>
                    {issue.rawValue && issue.resolvedValue && (
                      <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-[11px]">
                        <span className="rounded bg-[#FCFBF8] px-1.5 py-0.5 text-[#5B616A]">
                          raw: {issue.rawValue}
                        </span>
                        <span className="text-[#5B616A]">-&gt;</span>
                        <span className="rounded bg-[#FCFBF8] px-1.5 py-0.5 font-medium text-[#181B1F]">
                          resolved: {issue.resolvedValue}
                        </span>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="rounded-lg border border-[#DCD5C7] bg-[#F4F1EA] p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#1D4D4F]">
                  Design Note: Assure Inspections &amp; WAWM Shared Inbox
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#5B616A]">
                  An operations lead with ten minutes each morning needs the screen
                  to behave like an inspection checklist paired with a shared
                  inbox handoff. Each automated finding above acts like an
                  Assure inspection check (surfacing the specific degrading
                  service, baseline delta, and data-integrity caveats upfront),
                  while the &quot;Mark triaged&quot; toggle and &quot;Copy
                  handoff&quot; action turn that finding into a ready-to-route
                  message for a shared team inbox such as WAWM on WhatsApp.
                </p>
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
