"use client";

import { useEffect, useState } from "react";
import { prepareRetest } from "@/retest/resume";
import { openRetestInterview } from "../actions";

export default function OpenRetest({ userId, loopId }: { userId: string; loopId: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    openRetestInterview(loopId).then(retest => {
      if (!retest) {
        window.location.replace(`/retest/${loopId}`);
        return;
      }
      prepareRetest(sessionStorage, userId, retest.caseId, retest.sessionId);
      window.location.replace(`/interviews/${retest.caseId}`);
    }).catch(() => setFailed(true));
  }, [userId, loopId]);

  return failed
    ? <p role="alert">Your retest couldn’t be opened. Reload this page to try again.</p>
    : <p>Opening your retest…</p>;
}
