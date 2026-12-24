import { Suspense } from "react";
import { connection } from "next/server";
import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/session";
import { userActivity, userProfile } from "@/profile/store";
import AnalyticsClient, { type AnalyticsTab } from "./AnalyticsClient";
import { publicCaseId } from "@/lib/cases/public-id";

export const metadata: Metadata = {
  title: "Analytics",
};

function parseTab(raw: string | string[] | undefined): AnalyticsTab {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === "overview" || value === "matrix" || value === "habits" || value === "history") {
    return value;
  }
  return "overview";
}

async function AnalyticsLoader({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const user = await requirePageUser("/analytics");
  const params = await searchParams;
  const profile = await userProfile(user.id);
  const activity = await userActivity(user.id);
  return (
    <AnalyticsClient
      profile={profile}
      history={activity.history.map(item => ({ ...item, caseId: publicCaseId(item.caseId) }))}
      initialTab={parseTab(params.tab)}
    />
  );
}

export default function AnalyticsPage({ searchParams }: PageProps<"/analytics">) {
  return (
    <Suspense fallback={<section className="progress"><p>Loading analytics…</p></section>}>
      <AnalyticsLoader searchParams={searchParams} />
    </Suspense>
  );
}
