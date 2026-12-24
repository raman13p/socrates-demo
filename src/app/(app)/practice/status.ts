import { listAttempts } from "@/lib/attempts/store";

export async function drillStatus(userId: string) {
  const attempts = await listAttempts(userId);
  if (attempts.some(({ attempt }) => attempt.parentAttemptId)) return "Rewritten";
  return attempts.length ? "Attempted" : "Not started";
}
