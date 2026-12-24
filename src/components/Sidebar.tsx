"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { signOutAction } from "@/app/(app)/settings/actions";
import { preferences, subscribe } from "@/app/interviews/audio";
import navStyles from "./nav.module.css";
import { readTrack, trackFromPath, trackHref, writeTrack, type Track } from "./track";

type ThemeChoice = "system" | "light" | "dark";

export function Theme({ userId, initialTheme = "system" }: { userId?: string; initialTheme?: ThemeChoice }) {
  const theme = useSyncExternalStore(
    subscribe,
    () => {
      const prefix = userId ? `socrates.${userId}.` : "socrates.";
      const stored = localStorage.getItem(prefix + "theme");
      if (stored === "light" || stored === "dark" || stored === "system") return stored;
      return initialTheme ?? preferences(localStorage, userId).theme;
    },
    () => initialTheme,
  );
  if (theme === "system") return null;
  return <style>{`:root {
    color-scheme: ${theme};
    --background: light-dark(#f4f6fb, #090d16);
    --surface: light-dark(#ffffff, #111827);
    --surface-glass: light-dark(rgba(255, 255, 255, 0.78), rgba(17, 24, 39, 0.74));
    --surface-elevated: light-dark(#ffffff, #172033);
    --text: light-dark(#0f172a, #f1f5f9);
    --muted: light-dark(#4b5a72, #94a3b8);
    --accent: light-dark(#3652e8, #60a5fa);
    --accent-2: light-dark(#0ea5e9, #818cf8);
    --accent-gradient: ${theme === "dark"
      ? "linear-gradient(135deg, #60a5fa 0%, #6366f1 100%)"
      : "linear-gradient(135deg, #3652e8 0%, #0ea5e9 100%)"};
    --on-accent: light-dark(#ffffff, #071121);
    --panel: light-dark(#ebf0ff, rgba(96, 165, 250, 0.12));
    --line: light-dark(rgba(15, 23, 42, 0.1), rgba(148, 163, 184, 0.16));
    --glass-border: light-dark(rgba(255, 255, 255, 0.75), rgba(255, 255, 255, 0.09));
    --glow: light-dark(rgba(54, 82, 232, 0.08), rgba(96, 165, 250, 0.14));
    --success: light-dark(#15803d, #4ade80);
    --warning: light-dark(#b45309, #fbbf24);
    --danger: light-dark(#dc2626, #f87171);
  }`}</style>;
}

interface NavItem {
  label: string;
  href: string;
  path: string;
  track?: Track;
}

const workspaceLinks: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", path: "M3 12 12 4l9 8v8h-6v-6H9v6H3z" },
];

const trackLinks: NavItem[] = [
  { label: "Consulting", href: "/consulting", path: "M4 7h16v12H4zM9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M4 12h16", track: "consulting" },
  { label: "Product Management", href: "/pm", path: "M12 3 4 7.5v9L12 21l8-4.5v-9zM4 7.5 12 12l8-4.5M12 12v9", track: "pm" },
];

const toolLinks: NavItem[] = [
  { label: "Learn", href: "/learn", path: "M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14" },
  { label: "Interview", href: "/interviews", path: "M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v4M9 22h6" },
  { label: "Analytics", href: "/analytics", path: "M4 20v-7M11 20V8M18 20V3" },
  { label: "Finals", href: "/finals", path: "M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 21h8M9 18h6" },
  { label: "Settings", href: "/settings", path: "M3 6h6m4 0h8M3 18h10m4 0h4M3 12h2m4 0h12M9 4v4h4V4zM5 10v4h4v-4zM13 16v4h4v-4z" },
];

interface SidebarUser {
  id: string;
  email: string;
  name: string;
}

export default function Sidebar({
  user,
  initialTheme = "system",
}: {
  user?: SidebarUser;
  initialTheme?: ThemeChoice;
}) {
  return (
    <>
      <Theme userId={user?.id} initialTheme={initialTheme} />
      <Suspense fallback={<header className="sidebar">Socrates</header>}>
        <Navigation user={user} />
      </Suspense>
    </>
  );
}

function Navigation({ user }: { user?: SidebarUser }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  const savedTrack = useSyncExternalStore<Track>(
    subscribe,
    () => readTrack(localStorage, user?.id),
    () => "consulting",
  );

  const routeTrack = trackFromPath(pathname);
  const activeTrack = routeTrack ?? savedTrack;

  useEffect(() => {
    if (!routeTrack) return;
    if (readTrack(localStorage, user?.id) !== routeTrack) {
      writeTrack(localStorage, routeTrack, user?.id);
      window.dispatchEvent(new Event("storage"));
    }
  }, [routeTrack, user?.id]);

  function selectTrack(next: Track) {
    writeTrack(localStorage, next, user?.id);
    window.dispatchEvent(new Event("storage"));
    setOpen(false);
    router.push(trackHref(next));
  }

  function renderLink({ label, href, path, track }: NavItem) {
    const active = pathname === href || pathname.startsWith(href + "/");
    return (
      <Link
        key={href}
        href={href}
        aria-current={active ? "page" : undefined}
        onClick={() => {
          if (track) {
            writeTrack(localStorage, track, user?.id);
            window.dispatchEvent(new Event("storage"));
          }
          setOpen(false);
        }}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <path d={path} />
        </svg>
        <span>{label}</span>
        {track && activeTrack === track && <i className={navStyles.trackDot} aria-hidden="true" />}
      </Link>
    );
  }

  return (
    <header className="sidebar">
      <div className="brand">
        <Link href="/" className={navStyles.brandLink}>
          <span className={navStyles.brandMark} aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 32 32" fill="currentColor" stroke="none">
              <path d="M2 10 16 2l14 8v2H2zm4 4h4v12H6zm8 0h4v12h-4zm8 0h4v12h-4zM3 28h26v2H3z" />
            </svg>
          </span>
          Socrates
        </Link>
        <button type="button" aria-expanded={open} aria-controls="navigation" onClick={() => setOpen(!open)}>
          {open ? "Close" : "Menu"}
        </button>
      </div>

      <div className={`${navStyles.drawer} ${open ? navStyles.drawerOpen : ""}`}>
        <div className={navStyles.trackBox} role="group" aria-label="Preparation track">
          <span className={navStyles.trackHeading}>Active track</span>
          <div className={navStyles.trackSwitch}>
            <button
              type="button"
              className={`${navStyles.trackBtn} ${activeTrack === "consulting" ? navStyles.trackBtnActive : ""}`}
              aria-pressed={activeTrack === "consulting"}
              onClick={() => selectTrack("consulting")}
            >
              Consulting
            </button>
            <button
              type="button"
              className={`${navStyles.trackBtn} ${activeTrack === "pm" ? navStyles.trackBtnActive : ""}`}
              aria-pressed={activeTrack === "pm"}
              onClick={() => selectTrack("pm")}
            >
              PM
            </button>
          </div>
        </div>

        <nav id="navigation" aria-label="Main" className={open ? "open" : ""}>
          {workspaceLinks.map(renderLink)}
          <span className={navStyles.sectionLabel}>Tracks</span>
          {trackLinks.map(renderLink)}
          <span className={navStyles.sectionLabel}>Prep</span>
          {toolLinks.map(renderLink)}
        </nav>

        {user && (
          <div className={navStyles.account}>
            <span className={navStyles.accountName}>{user.name}</span>
            <small className={navStyles.accountEmail}>{user.email}</small>
            <form action={signOutAction} className={navStyles.signOutForm}>
              <button type="submit" className={navStyles.signOutBtn}>Sign out</button>
            </form>
          </div>
        )}
      </div>
    </header>
  );
}
