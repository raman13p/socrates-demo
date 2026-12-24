import Link from "next/link";
import { publicCaseId } from "@/lib/cases/public-id";
import { loopForRetest, loopForSession } from "@/retest/store";
import { startFix } from "./actions";
import { outcomeLabel } from "./labels";

export default async function FixThis({ userId, caseId, sessionId, hasFix }: {
  userId: string; caseId: string; sessionId: string; hasFix: boolean;
}) {
  const loop = await loopForSession(userId, sessionId);
  const retestOf = await loopForRetest(userId, sessionId);
  return <>
    {retestOf && <p>This was your retest for {retestOf.skill} ·{" "}
      <Link className={loop ? undefined : "primary"} href={`/retest/${retestOf.id}`}>See before and after →</Link></p>}
    {loop?.result && (
      <p>Fix and retest · {outcomeLabel[loop.result.outcome]} ·{" "}
        <Link href={`/retest/${loop.id}`}>See before and after →</Link></p>
    )}
    {loop && !loop.result && (
      <p><Link className="primary" href={`/retest/${loop.id}`}>Resume fix and retest</Link></p>
    )}
    {!loop && hasFix && <form action={startFix.bind(null, publicCaseId(caseId), sessionId)}>
      <button type="submit">Fix this</button>
    </form>}
  </>;
}
