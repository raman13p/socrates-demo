import "server-only";
import { devSignInEnabled } from "../auth/policy";
import { fileStorage } from "./files";
import { connect, databaseStorage } from "./postgres";
import type { Storage } from "./types";

// Kept on globalThis so that reloading code in development doesn't open more connections.
const shared = globalThis as typeof globalThis & { socratesStorage?: Storage };

/** Files on this computer, or the database when DATABASE_URL is set. */
export function storage(): Storage {
  if (process.env.VERCEL && !process.env.DATABASE_URL) {
    throw new Error("Set DATABASE_URL: files saved on Vercel are lost.");
  }
  if (shared.socratesStorage) return shared.socratesStorage;
  // Tests never touch a real database, even in a terminal that has its address.
  if (!process.env.DATABASE_URL || process.env.NODE_TEST_CONTEXT) return shared.socratesStorage = fileStorage;
  // The test sign-in believes any email typed into it, so it must never open real students' data.
  if (devSignInEnabled()) {
    throw new Error("The test sign-in can't be used with the hosted database. Remove DATABASE_URL from .env.local.");
  }
  return shared.socratesStorage = databaseStorage(connect(process.env.DATABASE_URL));
}
