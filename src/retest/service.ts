import "server-only";
import { interviewCases } from "../interview/plan";
import { loadCatalog } from "../lib/cases/catalog";
import { forStudent } from "../lib/llm/budget";
import { userProfile } from "../profile/store";
import { evaluateExercise } from "./evaluate";
import { pickRetestCase, type Loop } from "./loop";
import { gradeExercise, seenCases } from "./store";

export function gradeFix(userId: string, id: string, intent: "submit" | "retry") {
  return forStudent(userId, () => gradeExercise(userId, id, loop => evaluateExercise(userId, loop), intent));
}

export async function chooseRetestCase(userId: string, loop: Loop) {
  const catalog = loadCatalog();
  const track = catalog.find(row => row.id === loop.caseId)?.track;
  const available = catalog.filter(row => interviewCases.has(row.id) && row.track === track);
  return pickRetestCase(await userProfile(userId), available, await seenCases(userId), loop, Date.now());
}
