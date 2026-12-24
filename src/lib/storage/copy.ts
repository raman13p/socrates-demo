import "server-only";
import { existsSync, readdirSync } from "node:fs";
import { fileStorage } from "./files";
import type { Document, Storage } from "./types";
import { hasLegacyData, profilePath, siteSpendPath, userDir } from "./user";

/**
 * Copies these students' saved files to the database. Anything the database already has stays as it is there.
 * An interview is copied whole or not at all, so turns from two places never mix.
 * Logs of what past AI calls cost stay on this computer: the site never reads them.
 */
export async function copyFiles(target: Storage, userIds: string[]) {
  if (hasLegacyData()) {
    throw new Error("Some interviews here don't belong to a student yet. Sign in once on this computer, then copy again.");
  }
  const everyone = existsSync(".data/users") ? readdirSync(".data/users").filter(name => !name.startsWith(".")) : [];
  let copied = 0;
  let kept = 0;
  const count = (added: boolean, files = 1) => {
    if (added) copied += files;
    else kept += files;
  };
  for (const userId of userIds.filter(id => everyone.includes(id))) {
    const interviews = new Map<string, Document[]>();
    for (const file of await fileStorage.find(userDir(userId))) {
      const folder = /^users\/[^/]+\/interviews\/[^/]+(?=\/)/.exec(file.path)?.[0];
      if (folder) interviews.set(folder, [...interviews.get(folder) ?? [], file]);
      // The profile is worked out from the interviews, so it isn't copied.
      else if (file.path !== profilePath(userId)) count(await target.create(file.path, file.body));
    }
    for (const [folder, saved] of interviews) {
      count(await target.exclusive(folder, async inside => {
        if ((await inside.find(folder)).length) return false;
        for (const { path, body } of saved) await inside.create(path, body);
        return true;
      }), saved.length);
    }
    // One made before these interviews arrived would leave them out. The site makes a new one when it's missing.
    await target.take(profilePath(userId));
  }
  // The whole site's spending today, so moving doesn't start the daily limit again.
  const spent = await fileStorage.read(siteSpendPath);
  if (spent !== null) count(await target.create(siteSpendPath, spent));
  return { copied, kept, skippedStudents: everyone.filter(id => !userIds.includes(id)).length };
}
