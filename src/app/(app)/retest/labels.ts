import type { Outcome } from "@/retest/loop";

export const outcomeLabel: Record<Outcome, string> = {
  improved: "Improved",
  same: "Same",
  "not-yet": "Not yet",
  insufficient: "Too little evidence to say",
};
