"use server";

import "server-only";
import { z } from "zod";
import { parseEntryForm, type FinalsEntry } from "@/finals/entries";
import { addEntry, deleteEntry, listEntries, updateEntry } from "@/finals/store";
import { requireUser } from "@/lib/auth/session";

export interface SaveResult {
  entries: FinalsEntry[];
  error?: string;
}

export async function saveEntry(form: FormData): Promise<SaveResult> {
  const user = await requireUser();
  const parsed = parseEntryForm(form);
  if (!parsed.success) return { entries: await listEntries(user.id), error: parsed.error.issues[0].message };
  const id = form.get("id");
  if (typeof id === "string" && id) await updateEntry(user.id, z.uuid().parse(id), parsed.data);
  else await addEntry(user.id, parsed.data);
  return { entries: await listEntries(user.id) };
}

export async function removeEntry(id: string): Promise<FinalsEntry[]> {
  const user = await requireUser();
  await deleteEntry(user.id, z.uuid().parse(id));
  return await listEntries(user.id);
}
