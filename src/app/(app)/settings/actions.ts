"use server";

import "server-only";
import { requireUser } from "@/lib/auth/session";
import { settingsSchema, writeSettings, type UserSettings } from "@/lib/settings/store";

export async function saveSettings(next: UserSettings): Promise<UserSettings> {
  const user = await requireUser();
  return await writeSettings(user.id, settingsSchema.parse(next));
}

export async function signOutAction() {
  const { signOut } = await import("@/auth");
  await signOut({ redirectTo: "/sign-in" });
}
