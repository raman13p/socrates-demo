import { z } from "zod";

export const tracks = ["consulting", "pm", "other"] as const;
export const stages = ["applied", "shortlisted", "interviewing", "offer", "rejected"] as const;

export type FinalsTrack = (typeof tracks)[number];
export type FinalsStage = (typeof stages)[number];

export const trackLabels: Record<FinalsTrack, string> = {
  consulting: "Consulting",
  pm: "Product management",
  other: "Other",
};

export const stageLabels: Record<FinalsStage, string> = {
  applied: "Applied",
  shortlisted: "Shortlisted",
  interviewing: "Interviewing",
  offer: "Offer",
  rejected: "Rejected",
};

export const entryInputSchema = z.strictObject({
  company: z.string().trim().min(1, "Add the company name.").max(80, "Keep the company name under 80 characters."),
  role: z.string().trim().min(1, "Add the role.").max(80, "Keep the role under 80 characters."),
  track: z.enum(tracks, "Choose a track."),
  stage: z.enum(stages, "Choose a stage."),
  date: z.iso.date("Use a valid date.").optional(),
  note: z.string().trim().max(500, "Keep the note under 500 characters.").optional(),
});

export const entrySchema = entryInputSchema.extend({
  id: z.uuid(),
  updatedAt: z.number().int(),
});

export type EntryInput = z.infer<typeof entryInputSchema>;
export type FinalsEntry = z.infer<typeof entrySchema>;

function field(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value : undefined;
}

// Blank optional fields arrive as "" from the form and mean "not set".
function optionalField(form: FormData, name: string) {
  const value = field(form, name)?.trim();
  return value ? value : undefined;
}

export function parseEntryForm(form: FormData) {
  return entryInputSchema.safeParse({
    company: field(form, "company"),
    role: field(form, "role"),
    track: field(form, "track"),
    stage: field(form, "stage"),
    date: optionalField(form, "date"),
    // Browsers submit textarea line breaks as \r\n but count them as one character against maxLength.
    note: optionalField(form, "note")?.replaceAll("\r\n", "\n"),
  });
}

// Within a stage: upcoming dates soonest first, then undated, then past dates most recent first.
function compareEntries(today: string) {
  const rank = (entry: FinalsEntry) => (!entry.date ? 1 : entry.date >= today ? 0 : 2);
  return (a: FinalsEntry, b: FinalsEntry) => {
    const byRank = rank(a) - rank(b);
    if (byRank !== 0) return byRank;
    if (a.date && b.date && a.date !== b.date) {
      return rank(a) === 0 ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date);
    }
    return a.company.localeCompare(b.company);
  };
}

export function groupEntries(entries: FinalsEntry[], today: string) {
  return stages
    .map(stage => ({
      stage,
      entries: entries.filter(entry => entry.stage === stage).sort(compareEntries(today)),
    }))
    .filter(group => group.entries.length > 0);
}

export function practiceHref(track: FinalsTrack) {
  return track === "other" ? "/library" : `/library?track=${track}`;
}

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Fixed format so server and browser render the same text whatever their locale.
export function formatDate(isoDate: string) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return `${day} ${months[month - 1]} ${year}`;
}
