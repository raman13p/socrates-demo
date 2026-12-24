"use client";

import Link from "next/link";

export default function Retry({ caseId, sessionId }: { caseId: string; sessionId: string }) {
  return <Link className="primary" href={`/interviews/${caseId}`} onClick={() => {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith("interview-") && key.endsWith(caseId) && sessionStorage.getItem(key) === sessionId) {
        for (const suffix of ["", "-draft", "-sent"]) sessionStorage.removeItem(key + suffix);
      }
    }
  }}>Try again</Link>;
}
