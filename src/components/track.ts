export type Track = "consulting" | "pm";

export function trackStorageKey(userId?: string): string {
  return userId ? `socrates.${userId}.track` : "socrates.track";
}

export function parseTrack(raw: unknown): Track | null {
  return raw === "consulting" || raw === "pm" ? raw : null;
}

export function readTrack(storage: Pick<Storage, "getItem">, userId?: string): Track {
  return parseTrack(storage.getItem(trackStorageKey(userId))) ?? "consulting";
}

export function writeTrack(storage: Pick<Storage, "setItem">, track: Track, userId?: string): void {
  storage.setItem(trackStorageKey(userId), track);
}

export function trackFromPath(pathname: string): Track | null {
  if (pathname === "/consulting" || pathname.startsWith("/consulting/")) return "consulting";
  if (pathname === "/pm" || pathname.startsWith("/pm/")) return "pm";
  return null;
}

export function trackHref(track: Track): "/consulting" | "/pm" {
  return track === "pm" ? "/pm" : "/consulting";
}

export function trackLabel(track: Track): string {
  return track === "pm" ? "Product Management" : "Consulting";
}
