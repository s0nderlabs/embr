// Pure bookkeeping of ops/e2e.ts (resume, coverage, exit code), kept apart so it can be unit
// tested without devnet (ops/e2e/run-logic.test.ts).

export type Coverage = "live" | "reference" | "deferred" | "skipped" | "failed";

export interface StepRecord {
  phase: string;
  step: string;
  instructions: string[];
  ok: boolean;
  how: Coverage;
  signature?: string;
  explorer?: string;
  note?: string;
  error?: string;
  at: string;
}

export interface CoverageEntry {
  how: Coverage;
  steps: string[];
  signatures: string[];
}

/**
 * A success (live, then reference) always wins. Among the rest a real failure outranks a
 * deferral or a skip recorded before or after it, so a failed attempt is never hidden.
 */
const RANK: Record<Coverage, number> = { live: 4, reference: 3, failed: 2, deferred: 1, skipped: 0 };

/** What a recorded step proves: its own `how` on success; deferred/skipped notes stay as is; else failed. */
export function stepCoverage(s: StepRecord): Coverage {
  if (s.ok) return s.how;
  return s.how === "deferred" || s.how === "skipped" ? s.how : "failed";
}

/** Per-instruction coverage over every recorded step. */
export function coverageOf(steps: StepRecord[], instructions: readonly string[]): Record<string, CoverageEntry> {
  const cov: Record<string, CoverageEntry> = {};
  for (const ix of instructions) {
    const mine = steps.filter((s) => s.instructions.includes(ix));
    let best: Coverage = "skipped";
    for (const s of mine) {
      const how = stepCoverage(s);
      if (RANK[how] > RANK[best]) best = how;
    }
    cov[ix] = { how: best, steps: mine.map((s) => s.step), signatures: mine.filter((s) => s.ok && s.signature).map((s) => s.signature!) };
  }
  return cov;
}

/** `name` already passed in `phase` (a resume skips it). */
export function alreadyPassed(steps: StepRecord[], phase: string, name: string): boolean {
  return steps.some((s) => s.ok && s.phase === phase && s.step === name);
}

/**
 * Absolute deadline (unix s) for a step that creates something expiring `secs` from now. The
 * saved deadline is reused only when the step that used it already passed (later steps wait
 * for it); otherwise the step will run again and needs a deadline still in the future.
 */
export function deadlineFor(saved: string | undefined, stepPassed: boolean, now: number, secs: number): string {
  return stepPassed && saved ? saved : String(now + secs);
}

/**
 * Exit status of one invocation: 1 when it aborted or when a live step it ran (records from
 * index `firstStep` on) failed. Failures from earlier invocations kept in the run file, such as
 * the ones a `--resume` just retried, do not count.
 */
export function exitCode(steps: StepRecord[], firstStep: number, aborted: boolean): 0 | 1 {
  if (aborted) return 1;
  return steps.slice(firstStep).some((s) => !s.ok && s.how === "live") ? 1 : 0;
}
