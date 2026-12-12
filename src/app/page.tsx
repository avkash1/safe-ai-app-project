import { MorningDashboard } from "@/components/MorningDashboard";
import { getUsageDashboardData } from "@/lib/usage-store";

export default function HomePage() {
  const initialData = getUsageDashboardData();
  return <MorningDashboard initialData={initialData} />;
}
