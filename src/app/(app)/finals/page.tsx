import { Suspense } from "react";
import { connection } from "next/server";
import { listEntries } from "@/finals/store";
import { requirePageUser } from "@/lib/auth/session";
import FinalsClient from "./FinalsClient";

export const metadata = { title: "Finals · Socrates" };

// Students are in India; "upcoming" should follow their calendar day, not the server's.
function todayInIndia() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

async function FinalsLoader() {
  await connection();
  const user = await requirePageUser("/finals");
  return <FinalsClient initialEntries={await listEntries(user.id)} today={todayInIndia()} />;
}

export default function FinalsPage() {
  return (
    <Suspense fallback={<p>Loading your finals tracker…</p>}>
      <FinalsLoader />
    </Suspense>
  );
}
