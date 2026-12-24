import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";

export const DEFAULT_ALLOWED_DOMAIN = "iimb.ac.in";

const PUBLIC_PATHS = new Set(["/api/health", "/", "/about", "/privacy", "/terms", "/sign-in"]);
const providerSchema = z.enum(["microsoft-entra-id", "google"]);
const emailSchema = z.email();
const domainSchema = z.string().regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/);

// Reserved for made-up addresses, so a guest can never be a real person's account.
const GUEST_DOMAIN = "guest.invalid";

export type AuthProviderName = z.infer<typeof providerSchema>;

export interface OAuthConfig {
  provider: AuthProviderName;
  clientId: string;
  clientSecret: string;
  tenantId: string;
}

type Env = Record<string, string | undefined>;

export function allowedEmailDomain(env: Env = process.env): string {
  const raw = env.ALLOWED_EMAIL_DOMAIN?.trim().toLowerCase();
  if (!raw) return DEFAULT_ALLOWED_DOMAIN;
  return domainSchema.parse(raw);
}

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toLowerCase();
  const parsed = emailSchema.safeParse(trimmed);
  return parsed.success ? parsed.data : null;
}

export function isAllowedEmail(raw: unknown, domain = allowedEmailDomain()): boolean {
  const email = normalizeEmail(raw);
  if (!email) return false;
  const at = email.lastIndexOf("@");
  if (at <= 0) return false;
  return email.slice(at + 1) === domain.toLowerCase();
}

export function userIdFromEmail(email: string): string {
  const normalized = normalizeEmail(email);
  if (!normalized) throw new Error("Invalid email");
  return createHash("sha256").update(normalized).digest("hex").slice(0, 32);
}

export function displayNameFromEmail(email: string): string {
  const normalized = normalizeEmail(email);
  if (!normalized) return "Student";
  const local = normalized.slice(0, normalized.indexOf("@"));
  const words = local.split(/[._-]+/).filter(Boolean);
  if (!words.length) return "Student";
  return words.map(word => word[0].toUpperCase() + word.slice(1)).join(" ");
}

export function oauthConfig(env: Env = process.env): OAuthConfig | null {
  const clientId = env.AUTH_CLIENT_ID?.trim();
  const clientSecret = env.AUTH_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  const rawProvider = env.AUTH_PROVIDER?.trim().toLowerCase();
  const provider = rawProvider ? providerSchema.parse(rawProvider) : "microsoft-entra-id";
  const tenantId = env.AUTH_TENANT_ID?.trim() || "common";
  return { provider, clientId, clientSecret, tenantId };
}

export function devSignInEnabled(env: Env = process.env): boolean {
  if (env.NODE_ENV === "production") return false;
  return oauthConfig(env) === null;
}

/** The public demo lets anyone in with a fresh guest account. Off unless DEMO_MODE is "true". */
export function guestSignInEnabled(env: Env = process.env): boolean {
  return env.DEMO_MODE?.trim() === "true";
}

export function newGuest(env: Env = process.env): { id: string; email: string; name: string } | null {
  if (!guestSignInEnabled(env)) return null;
  const email = `guest-${randomUUID()}@${GUEST_DOMAIN}`;
  return { id: userIdFromEmail(email), email, name: "Guest" };
}

/** Whether a signed-in email may use the site: the institution's, or a guest's while the demo is on. */
export function mayUseSite(raw: unknown, env: Env = process.env): boolean {
  return isAllowedEmail(raw, allowedEmailDomain(env)) ||
    (guestSignInEnabled(env) && isAllowedEmail(raw, GUEST_DOMAIN));
}

/** A session from the test sign-in, which believes any email, stops working once that sign-in is off. */
export function sessionTrusted(provider: unknown, env: Env = process.env): boolean {
  if (provider === "guest") return guestSignInEnabled(env);
  return devSignInEnabled(env) || providerSchema.safeParse(provider).success;
}

export function authorizeDevEmail(
  rawEmail: unknown,
  env: Env = process.env,
): { id: string; email: string; name: string } | null {
  if (!devSignInEnabled(env)) return null;
  const email = normalizeEmail(rawEmail);
  if (!email || !isAllowedEmail(email, allowedEmailDomain(env))) return null;
  return {
    id: userIdFromEmail(email),
    email,
    name: displayNameFromEmail(email),
  };
}

export function canSignIn(
  input: { provider?: string | null; email?: string | null; emailVerified?: boolean | null },
  env: Env = process.env,
): boolean {
  const domain = allowedEmailDomain(env);
  if (input.provider === "dev") {
    return devSignInEnabled(env) && isAllowedEmail(input.email, domain);
  }
  if (input.provider === "guest") {
    return guestSignInEnabled(env) && isAllowedEmail(input.email, GUEST_DOMAIN);
  }
  if (input.provider === "google" && input.emailVerified !== true) {
    return false;
  }
  return isAllowedEmail(input.email, domain);
}

export function isPublicPath(pathname: string): boolean {
  const normalized = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  if (PUBLIC_PATHS.has(normalized)) return true;
  return normalized === "/api/auth" || normalized.startsWith("/api/auth/");
}

const callbackPath = z.string().max(2048).startsWith("/");

export function safeCallbackUrl(raw: unknown): string {
  const path = callbackPath.safeParse(raw);
  if (!path.success || path.data.startsWith("//") || path.data.includes("\\")) return "/home";
  if ([...path.data].some(char => char.charCodeAt(0) < 32 || char === "\x7f")) return "/home";

  const origin = "https://socrates.invalid";
  const url = URL.parse(path.data, origin);
  // Dot segments can turn a local path into a protocol-relative redirect.
  if (!url || url.origin !== origin || url.pathname.startsWith("//")) return "/home";
  if (url.pathname === "/sign-in" || url.pathname === "/sign-in/") return "/home";
  return path.data;
}

export function guardRequest(
  input: { pathname: string; search?: string; email?: string | null },
  env: Env = process.env,
): string | null {
  if (isPublicPath(input.pathname)) return null;
  if (mayUseSite(input.email, env)) return null;
  const target = input.pathname + (input.search ?? "");
  return `/sign-in?callbackUrl=${encodeURIComponent(target)}`;
}

export function authSecret(env: Env = process.env): string | undefined {
  const explicit = env.AUTH_SECRET?.trim();
  if (explicit) return explicit;
  if (env.NODE_ENV === "production") return undefined;
  return createHash("sha256").update(`socrates-dev:${process.cwd()}`).digest("hex");
}
