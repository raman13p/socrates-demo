import "server-only";
import { existsSync, mkdirSync, readdirSync, renameSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { storage } from ".";
import { fileStorage } from "./files";

export const userIdSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);

// Paths in storage. File storage keeps them under .data/.
export function userDir(userId: string) {
  return `users/${userIdSchema.parse(userId)}`;
}

export function interviewsDir(userId: string) {
  return `${userDir(userId)}/interviews`;
}

export function attemptsDir(userId: string) {
  return `${userDir(userId)}/attempts`;
}

export function profilePath(userId: string) {
  return `${userDir(userId)}/profile.json`;
}

export function settingsPath(userId: string) {
  return `${userDir(userId)}/settings.json`;
}

export function finalsPath(userId: string) {
  return `${userDir(userId)}/finals.json`;
}

export function journeyPath(userId: string) {
  return `${userDir(userId)}/journey.json`;
}

export function spendPath(userId: string) {
  return `${userDir(userId)}/spend.json`;
}

export const siteSpendPath = "spend.json";

export function retestsDir(userId: string) {
  return `${userDir(userId)}/retests`;
}

function removeIfEmpty(dir: string) {
  if (!existsSync(dir)) return;
  if (readdirSync(dir).length === 0) rmdirSync(dir);
}

/** Whether files from before sign-in existed are still waiting for the first signed-in user. */
export function hasLegacyData() {
  if (!existsSync(".data") || existsSync(".data/users/.migrated")) return false;
  return existsSync(".data/interviews") || existsSync(".data/profiles/local.json") ||
    readdirSync(".data").some(name => name.endsWith(".json") && z.uuid().safeParse(name.slice(0, -5)).success);
}

// Legacy single-user files move once, to the first signed-in user. A database never held any.
export function migrateLegacyData(userId: string): boolean {
  const id = userIdSchema.parse(userId);
  if (storage() !== fileStorage) return false;
  const usersRoot = ".data/users";
  const marker = `${usersRoot}/.migrated`;
  if (existsSync(marker)) return false;
  mkdirSync(usersRoot, { recursive: true });
  const existingUsers = readdirSync(usersRoot).filter(name => name !== ".migrated" && name !== id);
  if (existingUsers.length > 0) return false;
  try {
    writeFileSync(marker, id, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "EEXIST") return false;
    throw error;
  }

  let moved = false;

  const legacyInterviews = ".data/interviews";
  if (existsSync(legacyInterviews) && statSync(legacyInterviews).isDirectory()) {
    const entries = readdirSync(legacyInterviews).filter(name => z.uuid().safeParse(name).success);
    if (entries.length > 0) {
      const target = `.data/${interviewsDir(id)}`;
      mkdirSync(target, { recursive: true });
      for (const entry of entries) {
        const dest = `${target}/${entry}`;
        if (!existsSync(dest)) {
          renameSync(`${legacyInterviews}/${entry}`, dest);
          moved = true;
        }
      }
      removeIfEmpty(legacyInterviews);
    }
  }

  const legacyProfile = ".data/profiles/local.json";
  if (existsSync(legacyProfile)) {
    const dest = `.data/${profilePath(id)}`;
    mkdirSync(`.data/${userDir(id)}`, { recursive: true });
    if (!existsSync(dest)) {
      renameSync(legacyProfile, dest);
      moved = true;
    }
    removeIfEmpty(".data/profiles");
  }

  if (existsSync(".data")) {
    const attemptFiles = readdirSync(".data").filter(
      name => name.endsWith(".json") && z.uuid().safeParse(name.slice(0, -5)).success,
    );
    if (attemptFiles.length > 0) {
      const target = `.data/${attemptsDir(id)}`;
      mkdirSync(target, { recursive: true });
      for (const file of attemptFiles) {
        const dest = `${target}/${file}`;
        if (!existsSync(dest)) {
          renameSync(`.data/${file}`, dest);
          moved = true;
        }
      }
    }
  }

  return moved;
}
