import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Morning Service Brief | 30-Day Operations Telemetry",
  description:
    "Actionable 10-minute morning operations brief across eight production services with automated data quality auditing and regression detection.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-[#F4F1EA] text-[#181B1F]">
        {children}
      </body>
    </html>
  );
}
