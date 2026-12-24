import { Suspense } from "react";
import Sidebar from "@/components/Sidebar";
import { requirePageUser } from "@/lib/auth/session";
import { readSettings } from "@/lib/settings/store";

async function AuthenticatedShell({ children }: { children: React.ReactNode }) {
  const user = await requirePageUser();
  const settings = await readSettings(user.id);
  return (
    <div className="shell">
      <Sidebar user={user} initialTheme={settings.theme} />
      <main className="dashboard">{children}</main>
    </div>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="shell"><header className="sidebar">Socrates</header><main className="dashboard" /></div>}>
      <AuthenticatedShell>{children}</AuthenticatedShell>
    </Suspense>
  );
}
