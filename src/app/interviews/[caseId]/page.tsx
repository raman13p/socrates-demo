import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { pilot } from "@/interview/plan";
import { requirePageUser } from "@/lib/auth/session";
import { caseIdFrom, publicCaseId } from "@/lib/cases/public-id";
import { readSettings } from "@/lib/settings/store";
import { cases } from "../cases";
import Room from "./Room";

export function generateStaticParams() {
  return pilot.options.map(id => ({ caseId: publicCaseId(id) }));
}

async function ProtectedRoom({ caseId }: { caseId: (typeof pilot.options)[number] }) {
  await connection();
  const user = await requirePageUser(`/interviews/${publicCaseId(caseId)}`);
  const settings = await readSettings(user.id);
  const [title, caseType, industry] = cases[caseId];
  return (
    <Room
      key={`${user.id}:${publicCaseId(caseId)}`}
      caseId={publicCaseId(caseId)}
      title={title}
      caseType={caseType}
      industry={industry}
      userId={user.id}
      initialSettings={settings}
    />
  );
}

export default async function Interview({ params }: { params: Promise<{ caseId: string }> }) {
  const id = pilot.safeParse(caseIdFrom((await params).caseId));
  if (!id.success) notFound();
  return <Suspense fallback={<p>Opening interview…</p>}><ProtectedRoom caseId={id.data} /></Suspense>;
}
