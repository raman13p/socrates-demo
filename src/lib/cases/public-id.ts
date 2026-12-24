import "server-only";
import { createHash } from "node:crypto";
import { loadCatalog } from "./catalog";

// A case's own ID names its casebook, so the browser only ever gets an ID made from the title.
// The code keeps cases with the same title apart and doesn't change when other cases are added.
const publicIds = new Map(loadCatalog().map(({ id, title }) => {
  const words = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return [id, `${words}-${createHash("sha256").update(id).digest("hex").slice(0, 6)}`];
}));
const caseIds = new Map([...publicIds].map(([id, publicId]) => [publicId, id]));

export function publicCaseId(id: string) {
  const publicId = publicIds.get(id);
  if (!publicId) throw new Error("Unknown case");
  return publicId;
}

export function caseIdFrom(publicId: string) {
  return caseIds.get(publicId) ?? null;
}
