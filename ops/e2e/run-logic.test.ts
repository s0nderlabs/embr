import { describe, expect, test } from "bun:test";
import { alreadyPassed, coverageOf, deadlineFor, exitCode, type Coverage, type StepRecord } from "./run-logic";

const at = "2026-12-06T00:00:00.000Z";
const rec = (phase: string, step: string, instructions: string[], ok: boolean, how: Coverage, signature?: string): StepRecord => ({
  phase,
  step,
  instructions,
  ok,
  how,
  at,
  ...(signature ? { signature } : {}),
});

describe("coverageOf", () => {
  test("no step at all is skipped", () => {
    expect(coverageOf([], ["settle"]).settle).toEqual({ how: "skipped", steps: [], signatures: [] });
  });

  test("a failed attempt after a deferral reads failed", () => {
    const steps = [
      rec("all", "settle + reclaim_position_rent", ["settle", "reclaim_position_rent"], false, "deferred"),
      rec("final", "settleTokens 1 Long", ["settle"], false, "live"),
    ];
    const cov = coverageOf(steps, ["settle", "reclaim_position_rent"]);
    expect(cov.settle!.how).toBe("failed");
    expect(cov.reclaim_position_rent!.how).toBe("deferred");
  });

  test("a later skip does not hide an earlier failure", () => {
    const steps = [
      rec("all", "execute_intent (anyone)", ["execute_intent"], false, "live"),
      rec("all", "Phoenix CPI paths", ["execute_intent", "agent_trade", "approve_trade"], false, "skipped"),
    ];
    const cov = coverageOf(steps, ["execute_intent", "agent_trade"]);
    expect(cov.execute_intent!.how).toBe("failed");
    expect(cov.agent_trade!.how).toBe("skipped");
  });

  test("success wins over any failure, before or after it", () => {
    const steps = [
      rec("all", "execute_intent (anyone)", ["execute_intent"], false, "live"),
      rec("trading", "execute_intent (anyone)", ["execute_intent"], true, "live", "SIG1"),
      rec("final", "final claim", ["claim"], false, "live"),
      rec("all", "collect one position", ["claim"], true, "live", "SIG2"),
      rec("all", "initialize (bootstrap tx)", ["initialize"], true, "reference", "SIG3"),
      rec("check", "initialize (bootstrap tx)", ["initialize"], false, "live"),
    ];
    const cov = coverageOf(steps, ["execute_intent", "claim", "initialize"]);
    expect(cov.execute_intent).toEqual({ how: "live", steps: ["execute_intent (anyone)", "execute_intent (anyone)"], signatures: ["SIG1"] });
    expect(cov.claim!.how).toBe("live");
    expect(cov.initialize!.how).toBe("reference");
  });

  test("live outranks reference", () => {
    const steps = [rec("all", "a", ["x"], true, "reference", "R"), rec("all", "b", ["x"], true, "live", "L")];
    expect(coverageOf(steps, ["x"]).x!.how).toBe("live");
  });
});

describe("resume", () => {
  test("only a passed step of the same phase counts as done", () => {
    const steps = [
      rec("all", "createIntent with a 45 s expiry", ["create_intent"], false, "live"),
      rec("trading", "createAgentAllowance", ["create_allowance"], true, "live"),
      rec("all", "cancelIntent", ["cancel_intent"], true, "live"),
    ];
    expect(alreadyPassed(steps, "all", "createIntent with a 45 s expiry")).toBe(false);
    expect(alreadyPassed(steps, "all", "createAgentAllowance")).toBe(false);
    expect(alreadyPassed(steps, "all", "cancelIntent")).toBe(true);
  });

  test("a saved deadline is reused only when its step already passed", () => {
    // The step passed: later steps wait for the deadline it was created with.
    expect(deadlineFor("1000", true, 5_000, 45)).toBe("1000");
    // The step failed earlier: a resume retries it with a fresh, future deadline.
    expect(deadlineFor("1000", false, 5_000, 45)).toBe("5045");
    // Fresh run.
    expect(deadlineFor(undefined, false, 5_000, 45)).toBe("5045");
    expect(deadlineFor(undefined, true, 5_000, 45)).toBe("5045");
  });
});

describe("exitCode", () => {
  const earlier = [rec("all", "x", ["sync"], false, "live")];

  test("failures from an earlier invocation do not fail a clean resume", () => {
    const steps = [...earlier, rec("all", "x", ["sync"], true, "live")];
    expect(exitCode(steps, earlier.length, false)).toBe(0);
  });

  test("a live failure in this invocation fails it", () => {
    const steps = [...earlier, rec("all", "y", ["claim"], false, "live")];
    expect(exitCode(steps, earlier.length, false)).toBe(1);
  });

  test("skipped and deferred notes are not failures", () => {
    const steps = [rec("all", "n", ["settle"], false, "deferred"), rec("all", "m", ["agent_trade"], false, "skipped")];
    expect(exitCode(steps, 0, false)).toBe(0);
  });

  test("an abort fails the invocation even with no failed step", () => {
    expect(exitCode([], 0, true)).toBe(1);
  });
});
