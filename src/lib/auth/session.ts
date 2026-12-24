import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { displayNameFromEmail, mayUseSite, normalizeEmail, userIdFromEmail } from "./policy";

export interface AppUser {
  id: string;
  email: string;
  name: string;
}

export class UnauthorizedError extends Error {
  constructor() {
    super("Unauthorized");
    this.name = "UnauthorizedError";
  }
}

const testUserStore = new AsyncLocalStorage<AppUser | null>();

export function runWithTestUser<T>(user: AppUser | null, fn: () => T): T {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Test session override is disabled in production");
  }
  return testUserStore.run(user, fn);
}

export async function getCurrentUser(): Promise<AppUser | null> {
  if (process.env.NODE_ENV !== "production") {
    const testUser = testUserStore.getStore();
    if (testUser !== undefined) return testUser;
  }
  let session;
  try {
    // Lazy import keeps server actions testable outside the Next.js router runtime.
    const { auth } = await import("@/auth");
    session = await auth();
  } catch {
    return null;
  }
  const email = normalizeEmail(session?.user?.email);
  if (!email || !mayUseSite(email)) return null;
  return {
    id: userIdFromEmail(email),
    email,
    name: session?.user?.name?.trim() || displayNameFromEmail(email),
  };
}

export async function requireUser(): Promise<AppUser> {
  const user = await getCurrentUser();
  if (!user) throw new UnauthorizedError();
  return user;
}

export async function requirePageUser(callbackUrl?: string): Promise<AppUser> {
  const user = await getCurrentUser();
  if (!user) {
    const { redirect } = await import("next/navigation");
    return redirect(callbackUrl ? `/sign-in?callbackUrl=${encodeURIComponent(callbackUrl)}` : "/sign-in");
  }
  return user;
}
