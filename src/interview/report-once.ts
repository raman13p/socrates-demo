import "server-only";
import { z } from "zod";
import { storage } from "../lib/storage";
import { ClaimLostError, withClaim } from "../lib/storage/claim";
import { interviewsDir } from "../lib/storage/user";
import { report } from "./report";

// Two pages opened together must not both pay to grade an interview, or show different grades.
// The second waits, then reads the saved report.
export async function reportOnce(userId: string, caseId: string, sessionId: string, mock?: Parameters<typeof report>[3]): ReturnType<typeof report> {
  if (!z.uuid().safeParse(sessionId).success) return null;
  const dir = `${interviewsDir(userId)}/${sessionId}`;
  if (await storage().read(`${dir}/0.json`) === null) return null;
  try {
    return await withClaim(`${dir}/report.claim`, commit =>
      report(userId, caseId, sessionId, mock, (path, body) => commit(inside => inside.write(path, body))));
  } catch (error) {
    // Another server took over while this one was frozen, so show its report.
    if (error instanceof ClaimLostError) return reportOnce(userId, caseId, sessionId, mock);
    throw error;
  }
}
