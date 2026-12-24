"use client";

import Link from "next/link";
import { Theme } from "@/components/Sidebar";

export default function ErrorPage({ reset, retry = reset }: { reset: () => void; retry?: () => void }) {
  return <main className="dashboard">
    <Theme />
    <section className="progress">
      <div className="meta"><span>Socrates</span></div>
      <h1>We couldn’t load this page</h1>
      <p>Try again or return home to choose a case.</p>
      <p><button className="primary" onClick={retry}>Try again</button>{" "}
        <Link href="/dashboard">Back to dashboard</Link></p>
    </section>
  </main>;
}
