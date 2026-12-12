import rawUsageData from "@/data/usage-raw.json";
import {
  buildUsageDashboard,
  sanitizeUsageRecords,
  type RawUsageRecord,
  type UsageApiResponse,
  type UsageQueryFilters,
} from "./usage";

const sanitizedDataset = sanitizeUsageRecords(rawUsageData as RawUsageRecord[]);

export function getUsageDashboardData(
  filters: UsageQueryFilters = {}
): UsageApiResponse {
  return buildUsageDashboard(
    sanitizedDataset.records,
    sanitizedDataset.issues,
    sanitizedDataset.totalRawRows,
    filters
  );
}
