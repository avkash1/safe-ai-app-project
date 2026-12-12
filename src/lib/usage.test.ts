import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildUsageDashboard,
  sanitizeUsageRecords,
  type RawUsageRecord,
} from "./usage.ts";

const rawDataset = JSON.parse(
  readFileSync(new URL("../data/usage-raw.json", import.meta.url), "utf8")
) as RawUsageRecord[];

test("sanitizeUsageRecords cleans all 5 rough edges in the 30-day dataset", () => {
  const result = sanitizeUsageRecords(rawDataset);

  assert.equal(result.totalRawRows, 241);
  assert.equal(result.records.length, 240);

  // Sorted chronologically by date then service
  for (let i = 1; i < result.records.length; i++) {
    const prev = result.records[i - 1];
    const curr = result.records[i];
    const cmp = prev.date.localeCompare(curr.date);
    assert.ok(cmp <= 0, `Records out of date order at index ${i}`);
    if (cmp === 0) {
      assert.ok(
        prev.service.localeCompare(curr.service) <= 0,
        `Records out of service order on ${curr.date}`
      );
    }
  }

  // Exact duplicate on 2026-10-12 payments-api removed
  const oct12Payments = result.records.filter(
    (r) => r.date === "2026-10-12" && r.service === "payments-api"
  );
  assert.equal(oct12Payments.length, 1);

  // Collision-aware reassignment: "Payments-API" on 2026-10-19 belongs to web-gateway
  const oct19Payments = result.records.filter(
    (r) => r.date === "2026-10-19" && r.service === "payments-api"
  );
  const oct19Gateway = result.records.filter(
    (r) => r.date === "2026-10-19" && r.service === "web-gateway"
  );
  assert.equal(oct19Payments.length, 1);
  assert.equal(oct19Payments[0].requests, 95398);
  assert.equal(oct19Gateway.length, 1);
  assert.equal(oct19Gateway[0].requests, 588035);
  assert.ok(oct19Gateway[0].flags.includes("service_reassigned"));

  // Negative cost on 2026-10-09 search excluded from spend
  const oct09Search = result.records.find(
    (r) => r.date === "2026-10-09" && r.service === "search"
  );
  assert.ok(oct09Search);
  assert.equal(oct09Search.cost_usd, null);
  assert.equal(oct09Search.rawCostUsd, -130.28);
  assert.ok(oct09Search.flags.includes("negative_cost"));

  // Missing p95 values preserved as null (not coerced to 0)
  const oct05Media = result.records.find(
    (r) => r.date === "2026-10-05" && r.service === "media-resize"
  );
  const oct15Auth = result.records.find(
    (r) => r.date === "2026-10-15" && r.service === "auth-api"
  );
  assert.equal(oct05Media?.p95_ms, null);
  assert.equal(oct15Auth?.p95_ms, null);
  assert.ok(oct05Media?.flags.includes("missing_p95"));
  assert.ok(oct15Auth?.flags.includes("missing_p95"));
});

test("sanitizeUsageRecords normalizes non-colliding service casing", () => {
  const sample: RawUsageRecord[] = [
    {
      date: "2026-10-01",
      service: "auth-api",
      region: "ap-south-1",
      requests: 1000,
      errors: 2,
      p95_ms: 90,
      cost_usd: 10,
    },
    {
      date: "2026-10-02",
      service: "Auth-API",
      region: "ap-south-1",
      requests: 1200,
      errors: 3,
      p95_ms: 95,
      cost_usd: 12,
    },
  ];
  const { records, issues } = sanitizeUsageRecords(sample);
  assert.equal(records.length, 2);
  assert.equal(records[1].service, "auth-api");
  assert.ok(records[1].flags.includes("casing_normalized"));
  assert.ok(issues.some((i) => i.kind === "casing_normalized"));
});

test("buildUsageDashboard excludes null p95 and negative cost from aggregates and flags regressions", () => {
  const { records, issues, totalRawRows } = sanitizeUsageRecords(rawDataset);
  const dashboard = buildUsageDashboard(records, issues, totalRawRows);

  assert.equal(dashboard.meta.availableServices.length, 8);
  assert.equal(dashboard.summary.missingP95Count, 2);
  assert.equal(dashboard.summary.invalidCostCount, 1);

  // Automated insight detection spots degrading search and costly/slow reports
  const searchInsight = dashboard.insights.find((i) => i.service === "search");
  assert.ok(searchInsight);
  assert.equal(searchInsight.severity, "critical");

  const reportsInsight = dashboard.insights.find((i) => i.service === "reports");
  assert.ok(reportsInsight);
  assert.equal(reportsInsight.severity, "watch");

  // Filtering to reports keeps its watch status because fleet median is preserved
  const reportsOnly = buildUsageDashboard(records, issues, totalRawRows, {
    service: "reports",
  });
  assert.equal(reportsOnly.services.length, 1);
  assert.equal(reportsOnly.services[0].status, "watch");
  assert.equal(reportsOnly.fleetServices.length, 8);

  // Verify null p95 on 2026-10-05 media-resize does not pull down weighted p95
  const mediaOnly = buildUsageDashboard(records, issues, totalRawRows, {
    service: "media-resize",
    startDate: "2026-10-05",
    endDate: "2026-10-05",
  });
  assert.equal(mediaOnly.summary.weightedP95Ms, null);
  assert.equal(mediaOnly.summary.missingP95Count, 1);
});
