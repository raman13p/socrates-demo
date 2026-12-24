import "server-only";
import { randomUUID } from "node:crypto";
import {
  appendFileSync, existsSync, linkSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync,
} from "node:fs";
import { uptime } from "node:os";
import { basename, dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { Document, Storage } from "./types";

const ROOT = ".data";
const LOG_BYTES = 5 * 1024 * 1024;
const code = (error: unknown) => (error instanceof Error && "code" in error ? error.code : null);

function file(path: string) {
  if (path.split("/").includes("..")) throw new Error("Invalid storage path");
  return `${ROOT}/${path}`;
}

function prepare(path: string) {
  const target = file(path);
  mkdirSync(dirname(target), { recursive: true });
  return target;
}

function read(path: string) {
  try {
    return readFileSync(file(path), "utf8");
  } catch (error) {
    if (code(error) === "ENOENT") return null;
    throw error;
  }
}

/** Saves a finished file under this name unless one is there. Nobody can read it half-written. */
function publish(target: string, body: string) {
  const temp = `${target}.${randomUUID()}.tmp`;
  writeFileSync(temp, body, { mode: 0o600 });
  try {
    linkSync(temp, target);
    return true;
  } catch (error) {
    if (code(error) === "EEXIST") return false;
    throw error;
  } finally {
    unlinkSync(temp);
  }
}

/**
 * Whether the process that wrote this lock has stopped, including by a restart of the computer.
 * An older version wrote empty locks; it can't still be running.
 */
function abandoned(pid: number, lockedAt: number) {
  if (!pid || !lockedAt) return true;
  if (lockedAt < Date.now() - uptime() * 1000) return true;
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return code(error) === "ESRCH";
  }
}

const ticket = () => `${process.pid} ${Date.now()} ${randomUUID()}`;

/**
 * Removes a lock whose holder has stopped. One process at a time may do that for each lock: the one holding the
 * "broken" file named after it. That file is a lock too, so it is cleared the same way if its holder stops.
 */
function clearAbandoned(path: string) {
  const held = read(path);
  if (held === null) return;
  const [pid, lockedAt, id = "old"] = held.split(" ");
  if (!abandoned(Number(pid), Number(lockedAt))) return;
  const broken = `${path}.${id}.broken`;
  if (!publish(file(broken), ticket())) return clearAbandoned(broken);
  // Read again: another process may have cleared this same lock just before.
  if (read(path) === held) unlinkSync(file(path));
  unlinkSync(file(broken));
}

// Server workers are separate processes, so the lock is a file naming its holder.
async function lock(key: string) {
  const path = `${key}.lock`;
  const target = prepare(path);
  const deadline = Date.now() + 15_000;
  while (!publish(target, ticket())) {
    clearAbandoned(path);
    if (Date.now() > deadline) throw new Error(`Storage is locked: ${key}`);
    await sleep(5);
  }
  return target;
}

/** The default: one file per document under .data/, for use on one computer. */
export const fileStorage: Storage = {
  async read(path) {
    return read(path);
  },

  async find(folder, names) {
    const root = file(folder);
    if (!existsSync(root)) return [];
    const found: Document[] = [];
    for (const entry of readdirSync(root, { recursive: true, encoding: "utf8" })) {
      const name = basename(entry);
      // Half-written copies, locks and logs aren't documents.
      if (names ? !names.includes(name) : !/\.(json|blocked)$/.test(name)) continue;
      const path = `${folder}/${entry}`;
      const body = read(path);
      if (body !== null) found.push({ path, body });
    }
    return found.sort((a, b) => (a.path < b.path ? -1 : 1));
  },

  async create(path, body) {
    return publish(prepare(path), body);
  },

  async write(path, body) {
    const target = prepare(path);
    const temp = `${target}.${randomUUID()}.tmp`;
    writeFileSync(temp, body, { mode: 0o600 });
    renameSync(temp, target);
  },

  async take(path) {
    const body = read(path);
    if (body === null) return null;
    try {
      unlinkSync(file(path));
    } catch (error) {
      if (code(error) === "ENOENT") return null;
      throw error;
    }
    return body;
  },

  async log(path, line) {
    await fileStorage.exclusive(path, async () => {
      const target = prepare(path);
      const size = statSync(target, { throwIfNoEntry: false })?.size ?? 0;
      if (size >= LOG_BYTES) renameSync(target, `${target}.1`);
      appendFileSync(target, `${line}\n`, { mode: 0o600 });
    });
  },

  async exclusive(key, run) {
    const path = await lock(key);
    try {
      return await run(fileStorage);
    } finally {
      rmSync(path, { force: true });
    }
  },
};
