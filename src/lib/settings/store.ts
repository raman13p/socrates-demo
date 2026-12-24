import "server-only";
import { z } from "zod";
import { storage } from "../storage";
import { settingsPath } from "../storage/user";

export const settingsSchema = z.strictObject({
  theme: z.enum(["system", "light", "dark"]),
  voice: z.boolean(),
  speed: z.union([z.literal(0.9), z.literal(1), z.literal(1.1)]),
  silenceSeconds: z.number().int().min(5).max(10).optional(),
});

export type UserSettings = z.infer<typeof settingsSchema>;

export const defaultSettings: UserSettings = {
  theme: "system",
  voice: true,
  speed: 1,
};

export async function readSettings(userId: string): Promise<UserSettings> {
  const saved = await storage().read(settingsPath(userId));
  return saved === null ? { ...defaultSettings } : settingsSchema.parse(JSON.parse(saved));
}

export async function writeSettings(userId: string, next: UserSettings): Promise<UserSettings> {
  const valid = settingsSchema.parse(next);
  await storage().write(settingsPath(userId), JSON.stringify(valid));
  return valid;
}
