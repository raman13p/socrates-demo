import { readFileSync } from "node:fs";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { loadCatalog } from "@/lib/cases/catalog";
import { caseDetail, startAction } from "@/lib/cases/filter";
import { caseIdFrom } from "@/lib/cases/public-id";

export default function CasePage({ params }: PageProps<"/library/[caseId]">) {
  return <Suspense fallback={<p>Loading case…</p>}><Detail params={params} /></Suspense>;
}

async function Detail({ params }: Pick<PageProps<"/library/[caseId]">, "params">) {
  const { caseId } = await params;
  const item = loadCatalog().find(entry => entry.id === caseIdFrom(caseId));
  if (!item) notFound();
  const { title, tags, prompt } = caseDetail(item, readFileSync(`content/cases/${item.id}/case.md`, "utf8"));
  const action = startAction(item.id);
  return <article style={{ display: "grid", gap: "var(--lg)", overflowWrap: "anywhere" }}>
    <Link href="/library">← Case library</Link>
    <h1>{title}</h1>
    <div>{tags.join(" · ").replaceAll("-", " ")}</div>
    <section className="progress">
      <h2>Case prompt</h2>
      <p style={{ whiteSpace: "pre-wrap" }}>{prompt}</p>
    </section>
    <div>{action ? <Link className="primary" href={action.href}>{action.label}</Link> : "Coming soon"}</div>
  </article>;
}
