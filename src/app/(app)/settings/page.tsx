import { Suspense } from "react";
import { connection } from "next/server";
import { requirePageUser } from "@/lib/auth/session";
import { readSettings } from "@/lib/settings/store";
import SettingsClient from "./SettingsClient";

export const metadata = { title: "Settings · Socrates" };

async function SettingsLoader() {
  await connection();
  const user = await requirePageUser("/settings");
  const settings = await readSettings(user.id);
  return <SettingsClient userId={user.id} email={user.email} initialSettings={settings} />;
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<p>Loading settings…</p>}>
      <SettingsLoader />
    </Suspense>
  );
}
