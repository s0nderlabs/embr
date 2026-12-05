// Standby poster decision (pure, unit-tested) and the loop that acts on it.
//
// The CRE workflow is the primary writer (on_report, cron 00:45 UTC). The reader is posters[0]: it
// waits for the CRE post until the standby deadline (01:30 UTC), then posts the same values itself
// (post_fix) or carries yesterday's value (carry_fix) when the day did not price. Days the index is
// missing before the target day are filled first, oldest first (from their evidence, else carried).

export type Decision =
  | { kind: "done"; by: "cre" | "other" | "carried" }
  | { kind: "not_started"; firstDay: number }
  | { kind: "wait"; until: number }
  | { kind: "post"; day: number }
  | { kind: "carry"; day: number }
  | { kind: "cannot_carry"; day: number }
  | { kind: "fill"; day: number };

export interface DecideInput {
  /** the fix day the job is for */
  day: number;
  nextDay: number;
  hasFirst: boolean;
  firstDay: number;
  now: number;
  deadline: number;
  action: "POST" | "CARRY";
  /** the ring slot for `day`, when nextDay > day */
  slot?: { day: number; status: number; flags: number } | null;
}

export const FLAG_CRE = 2;
export const STATUS_CARRIED = 3;

export function decide(i: DecideInput): Decision {
  if (i.nextDay > i.day) {
    if (!i.hasFirst) return { kind: "not_started", firstDay: i.firstDay };
    const s = i.slot;
    if (s && s.day === i.day) {
      if (s.flags & FLAG_CRE) return { kind: "done", by: "cre" };
      if (s.status === STATUS_CARRIED) return { kind: "done", by: "carried" };
    }
    return { kind: "done", by: "other" };
  }
  if (i.nextDay < i.day) return { kind: "fill", day: i.nextDay };
  if (i.now < i.deadline) return { kind: "wait", until: i.deadline };
  if (i.action === "POST") return { kind: "post", day: i.day };
  return i.hasFirst ? { kind: "carry", day: i.day } : { kind: "cannot_carry", day: i.day };
}
