"use client";

import React, { useMemo, useState } from "react";
import type { ServiceSummary } from "@/lib/usage";

export type ChartMetric = "errorRate" | "p95_ms" | "cost_usd" | "requests";

interface TrendChartProps {
  services: ServiceSummary[];
  selectedService: string;
  onSelectService?: (service: string) => void;
}

const SERVICE_COLORS: Record<string, string> = {
  search: "#C83E2B",
  reports: "#B56510",
  "media-resize": "#3B6E8C",
  "payments-api": "#1D4D4F",
  "web-gateway": "#236947",
  "auth-api": "#5B616A",
  notifications: "#7C6A58",
  ledger: "#8F7225",
};

const METRIC_META: Record<
  ChartMetric,
  {
    label: string;
    shortLabel: string;
    formatValue: (v: number) => string;
    formatAxis: (v: number) => string;
  }
> = {
  errorRate: {
    label: "Error Rate",
    shortLabel: "Error %",
    formatValue: (v) => `${(v * 100).toFixed(2)}%`,
    formatAxis: (v) => `${(v * 100).toFixed(1)}%`,
  },
  p95_ms: {
    label: "p95 Latency",
    shortLabel: "p95 ms",
    formatValue: (v) => `${Math.round(v).toLocaleString("en-US")} ms`,
    formatAxis: (v) => `${Math.round(v)}ms`,
  },
  cost_usd: {
    label: "Daily Spend",
    shortLabel: "Cost ($)",
    formatValue: (v) => `$${v.toFixed(2)}`,
    formatAxis: (v) => `$${Math.round(v)}`,
  },
  requests: {
    label: "Request Volume",
    shortLabel: "Requests",
    formatValue: (v) => v.toLocaleString("en-US"),
    formatAxis: (v) =>
      v >= 1000 ? `${Math.round(v / 1000)}k` : `${Math.round(v)}`,
  },
};

export function TrendChart({
  services,
  selectedService,
  onSelectService,
}: TrendChartProps) {
  const [metric, setMetric] = useState<ChartMetric>("errorRate");
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);

  const dates = useMemo(() => {
    const set = new Set<string>();
    for (const svc of services) {
      for (const pt of svc.dailyPoints) {
        set.add(pt.date);
      }
    }
    return Array.from(set).sort();
  }, [services]);

  const series = useMemo(() => {
    return services.map((svc) => {
      const byDate = new Map(svc.dailyPoints.map((p) => [p.date, p]));
      const values = dates.map((d) => {
        const p = byDate.get(d);
        if (!p) return null;
        return p[metric];
      });
      return {
        service: svc.service,
        status: svc.status,
        color: SERVICE_COLORS[svc.service] ?? "#1D4D4F",
        values,
      };
    });
  }, [services, dates, metric]);

  const { maxVal, minVal } = useMemo(() => {
    let max = 0;
    for (const s of series) {
      for (const v of s.values) {
        if (v !== null && v > max) max = v;
      }
    }
    if (max === 0) max = 1;
    return { minVal: 0, maxVal: max * 1.12 };
  }, [series]);

  // Baseline line when inspecting a single service
  const singleBaseline = useMemo(() => {
    if (series.length !== 1) return null;
    const valid = series[0].values.filter((v): v is number => v !== null);
    if (valid.length < 6) return null;
    const baseSlice = valid.slice(0, Math.max(3, Math.floor(valid.length * 0.6)));
    return baseSlice.reduce((a, b) => a + b, 0) / baseSlice.length;
  }, [series]);

  const width = 760;
  const height = 270;
  const padLeft = 56;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const xForIndex = (idx: number): number => {
    if (dates.length <= 1) return padLeft + plotW / 2;
    return padLeft + (idx / (dates.length - 1)) * plotW;
  };

  const yForValue = (val: number): number => {
    const ratio = (val - minVal) / Math.max(1e-9, maxVal - minVal);
    return padTop + plotH - ratio * plotH;
  };

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => minVal + t * (maxVal - minVal));

  const xTickIndices = useMemo(() => {
    if (dates.length === 0) return [];
    if (dates.length <= 6) return dates.map((_, i) => i);
    const step = Math.ceil((dates.length - 1) / 5);
    const indices: number[] = [];
    for (let i = 0; i < dates.length; i += step) {
      indices.push(i);
    }
    if (indices[indices.length - 1] !== dates.length - 1) {
      indices.push(dates.length - 1);
    }
    return indices;
  }, [dates]);

  const hoveredIdx = hoveredDate ? dates.indexOf(hoveredDate) : -1;

  // Build SVG path segments breaking cleanly across null values
  const buildSegments = (values: Array<number | null>): string[] => {
    const paths: string[] = [];
    let current = "";
    values.forEach((v, i) => {
      if (v === null) {
        if (current) {
          paths.push(current);
          current = "";
        }
        return;
      }
      const x = xForIndex(i).toFixed(1);
      const y = yForValue(v).toFixed(1);
      current += current ? ` L ${x} ${y}` : `M ${x} ${y}`;
    });
    if (current) paths.push(current);
    return paths;
  };

  const metricInfo = METRIC_META[metric];

  return (
    <section className="rounded-xl border border-[#DCD5C7] bg-[#FCFBF8] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[#5B616A]">
              Daily Trajectory
            </h2>
            {selectedService !== "all" && (
              <span className="inline-flex items-center rounded-md bg-[#E4EEEE] px-2 py-0.5 font-mono text-xs font-medium text-[#1D4D4F]">
                {selectedService}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[#5B616A]">
            {metric === "p95_ms"
              ? "Hollow markers mark days with null p95 telemetry (excluded from averages)."
              : metric === "cost_usd"
                ? "Hollow markers mark days with excluded negative billing records."
                : "Hover any date to compare exact daily service readings."}
          </p>
        </div>

        <div
          className="inline-flex rounded-lg border border-[#DCD5C7] bg-[#F4F1EA] p-0.5"
          role="tablist"
          aria-label="Chart metric"
        >
          {(Object.keys(METRIC_META) as ChartMetric[]).map((key) => {
            const active = metric === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMetric(key)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? "bg-[#1D4D4F] text-[#FCFBF8]"
                    : "text-[#5B616A] hover:text-[#181B1F]"
                }`}
              >
                {METRIC_META[key].shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {dates.length === 0 ? (
        <div className="flex h-60 items-center justify-center rounded-lg border border-dashed border-[#DCD5C7] text-sm text-[#5B616A]">
          No telemetry records match the active filters.
        </div>
      ) : (
        <div className="relative">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto overflow-visible select-none"
            role="img"
            aria-label={`${metricInfo.label} daily chart`}
            onMouseLeave={() => setHoveredDate(null)}
          >
            {/* Horizontal grid lines */}
            {yTicks.map((tick, i) => {
              const y = yForValue(tick);
              return (
                <g key={i}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={width - padRight}
                    y2={y}
                    stroke="#E8E2D5"
                    strokeWidth={1}
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    className="fill-[#5B616A] font-mono text-[10px]"
                  >
                    {metricInfo.formatAxis(tick)}
                  </text>
                </g>
              );
            })}

            {/* X axis labels */}
            {xTickIndices.map((idx) => {
              const x = xForIndex(idx);
              const label = dates[idx].slice(5);
              return (
                <text
                  key={dates[idx]}
                  x={x}
                  y={height - 10}
                  textAnchor="middle"
                  className="fill-[#5B616A] font-mono text-[10px]"
                >
                  {label}
                </text>
              );
            })}

            {/* Baseline reference line in single-service view */}
            {singleBaseline !== null && (
              <g>
                <line
                  x1={padLeft}
                  y1={yForValue(singleBaseline)}
                  x2={width - padRight}
                  y2={yForValue(singleBaseline)}
                  stroke="#8C8577"
                  strokeWidth={1}
                  strokeDasharray="4 4"
                />
                <text
                  x={width - padRight}
                  y={yForValue(singleBaseline) - 5}
                  textAnchor="end"
                  className="fill-[#5B616A] font-mono text-[10px]"
                >
                  early baseline {metricInfo.formatValue(singleBaseline)}
                </text>
              </g>
            )}

            {/* Hover vertical guide */}
            {hoveredIdx >= 0 && (
              <line
                x1={xForIndex(hoveredIdx)}
                y1={padTop}
                x2={xForIndex(hoveredIdx)}
                y2={padTop + plotH}
                stroke="#181B1F"
                strokeOpacity={0.22}
                strokeWidth={1}
                strokeDasharray="2 2"
              />
            )}

            {/* Data lines */}
            {series.map((s) => {
              const isHighlighted =
                selectedService === s.service || s.status === "action_needed";
              const segments = buildSegments(s.values);
              return (
                <g key={s.service}>
                  {segments.map((d, segIdx) => (
                    <path
                      key={segIdx}
                      d={d}
                      fill="none"
                      stroke={s.color}
                      strokeWidth={
                        series.length === 1 ? 2.4 : isHighlighted ? 2.2 : 1.4
                      }
                      strokeOpacity={
                        series.length === 1 || isHighlighted ? 1 : 0.55
                      }
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ))}

                  {/* Null gap indicators */}
                  {s.values.map((v, idx) => {
                    if (v !== null) return null;
                    return (
                      <circle
                        key={`gap-${idx}`}
                        cx={xForIndex(idx)}
                        cy={padTop + plotH - 4}
                        r={3.5}
                        fill="#FCFBF8"
                        stroke={s.color}
                        strokeWidth={1.5}
                      />
                    );
                  })}

                  {/* Active hover point */}
                  {hoveredIdx >= 0 && s.values[hoveredIdx] !== null && (
                    <circle
                      cx={xForIndex(hoveredIdx)}
                      cy={yForValue(s.values[hoveredIdx] as number)}
                      r={isHighlighted || series.length === 1 ? 4 : 3}
                      fill={s.color}
                      stroke="#FCFBF8"
                      strokeWidth={1.5}
                    />
                  )}
                </g>
              );
            })}

            {/* Invisible hover columns for snappy interaction */}
            {dates.map((d, idx) => {
              const colW = plotW / Math.max(1, dates.length - 1);
              const x =
                idx === 0
                  ? padLeft
                  : xForIndex(idx) - colW / 2;
              const w =
                idx === 0 || idx === dates.length - 1 ? colW / 2 : colW;
              return (
                <rect
                  key={d}
                  x={x}
                  y={padTop}
                  width={Math.max(4, w)}
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHoveredDate(d)}
                />
              );
            })}
          </svg>

          {/* Hover readout strip */}
          <div className="mt-2 min-h-[28px] rounded-lg border border-[#E8E2D5] bg-[#F4F1EA] px-3 py-1.5 text-xs">
            {hoveredIdx >= 0 ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="font-mono font-semibold text-[#181B1F]">
                  {dates[hoveredIdx]}
                </span>
                {series
                  .slice()
                  .sort((a, b) => (b.values[hoveredIdx] ?? -1) - (a.values[hoveredIdx] ?? -1))
                  .map((s) => {
                    const val = s.values[hoveredIdx];
                    return (
                      <span
                        key={s.service}
                        className="inline-flex items-center gap-1.5 tabular-nums"
                      >
                        <span
                          className="inline-block h-2 w-2 rounded-full"
                          style={{ backgroundColor: s.color }}
                        />
                        <span className="text-[#5B616A]">{s.service}:</span>
                        <span className="font-mono font-medium text-[#181B1F]">
                          {val === null ? "missing/excl." : metricInfo.formatValue(val)}
                        </span>
                      </span>
                    );
                  })}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {series.map((s) => (
                  <button
                    key={s.service}
                    type="button"
                    onClick={() =>
                      onSelectService?.(
                        selectedService === s.service ? "all" : s.service
                      )
                    }
                    className="inline-flex items-center gap-1.5 text-xs text-[#5B616A] hover:text-[#181B1F]"
                  >
                    <span
                      className="inline-block h-2 w-2 rounded-full"
                      style={{ backgroundColor: s.color }}
                    />
                    <span
                      className={
                        s.status === "action_needed"
                          ? "font-semibold text-[#C83E2B]"
                          : ""
                      }
                    >
                      {s.service}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
