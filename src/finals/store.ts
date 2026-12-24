import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { storage } from "@/lib/storage";
import type { Storage } from "@/lib/storage/types";
import { finalsPath } from "@/lib/storage/user";
import { entryInputSchema, entrySchema, type EntryInput, type FinalsEntry } from "./entries";

export async function listEntries(userId: string, from: Storage = storage()): Promise<FinalsEntry[]> {
  const saved = await from.read(finalsPath(userId));
  return saved === null ? [] : z.array(entrySchema).parse(JSON.parse(saved));
}

async function change(userId: string, next: (entries: FinalsEntry[]) => FinalsEntry[]) {
  const path = finalsPath(userId);
  await storage().exclusive(path, async inside =>
    inside.write(path, JSON.stringify(next(await listEntries(userId, inside)))));
}

function mustExist(entries: FinalsEntry[], id: string) {
  if (!entries.some(entry => entry.id === id)) throw new Error("Finals entry not found");
}

export async function addEntry(userId: string, input: EntryInput): Promise<FinalsEntry> {
  const entry = { ...entryInputSchema.parse(input), id: randomUUID(), updatedAt: Date.now() };
  await change(userId, entries => [...entries, entry]);
  return entry;
}

export async function updateEntry(userId: string, id: string, input: EntryInput): Promise<FinalsEntry> {
  const entry = { ...entryInputSchema.parse(input), id, updatedAt: Date.now() };
  await change(userId, entries => {
    mustExist(entries, id);
    return entries.map(item => item.id === id ? entry : item);
  });
  return entry;
}

export async function deleteEntry(userId: string, id: string) {
  await change(userId, entries => {
    mustExist(entries, id);
    return entries.filter(entry => entry.id !== id);
  });
}
