import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { drillStatus } from "@/app/(app)/practice/status";
import { requirePageUser } from "@/lib/auth/session";

async function Status() {
  await connection();
  const user = await requirePageUser();
  return <span className="status">{await drillStatus(user.id)}</span>;
}

export default function Card() {
  return (
    <section className="card">
      <div className="meta">
        <span>Case drill</span>
        <Suspense fallback={<span>…</span>}><Status /></Suspense>
      </div>
      <h2>Meal delivery</h2>
      <p>Profitability analysis <span aria-hidden="true">·</span>
        <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>
        </svg>
        About 2 min
      </p>
      <Link href="/drill/denominator-a" className="primary">Start drill <span aria-hidden="true">→</span></Link>
      <svg className="tiffin" viewBox="0 0 320 230" aria-hidden="true">
        <circle cx="162" cy="112" r="105" fill="currentColor" opacity=".1" stroke="none"/>
        <ellipse cx="166" cy="202" rx="121" ry="7" fill="currentColor" opacity=".17" stroke="none"/>
        <path d="M95 194Q40 164 33 85Q97 124 95 194M95 194Q65 133 33 85M77 163l-4-32m-8 10-20-10
          M228 196Q222 125 287 103Q281 169 228 196L287 103M248 164l24-11m-11-9v-23
          M225 153Q262 97 246 60Q221 86 218 121"/>
        <g fill="var(--panel)" strokeWidth="2.5">
          <rect x="119" y="26" width="82" height="66" rx="15"/>
          <rect x="126" y="33" width="68" height="51" rx="9"/>
          <path id="tier" d="M92 150h136l-4 34c-2 23-126 23-128 0z"/>
          <use href="#tier" y="-37"/><use href="#tier" y="-74"/>
          <ellipse cx="160" cy="76" rx="69" ry="17"/>
          <ellipse cx="160" cy="74" rx="54" ry="11"/>
          <rect x="145" y="58" width="30" height="15" rx="6"/>
          <rect x="150" y="91" width="20" height="93" rx="5"/>
          <rect x="145" y="116" width="30" height="35" rx="6"/>
          <path d="M151 125h18m-18 7h18m-18 7h18"/>
        </g>
        <path strokeWidth="5" d="M207 94v14m8-16v14m-8 26v14m8-16v14m-8 26v14m8-16v14"/>
        <path d="M72 63h18m-9-9v18m184 11h12m-6-6v12M39 193h29m200 0h25"/>
      </svg>
    </section>
  );
}
