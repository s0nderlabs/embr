import { describe, expect, test } from "bun:test";
import { decide, type DecideInput } from "../src/standby";

const base: DecideInput = { day: 20793, nextDay: 20793, hasFirst: true, firstDay: 20790, now: 1000, deadline: 2000, action: "POST" };

describe("standby decision", () => {
  test("waits for the CRE post until the deadline", () => {
    expect(decide(base)).toEqual({ kind: "wait", until: 2000 });
  });
  test("posts or carries after the deadline", () => {
    expect(decide({ ...base, now: 2000 })).toEqual({ kind: "post", day: 20793 });
    expect(decide({ ...base, now: 2001, action: "CARRY" })).toEqual({ kind: "carry", day: 20793 });
    expect(decide({ ...base, now: 2001, action: "CARRY", hasFirst: false })).toEqual({ kind: "cannot_carry", day: 20793 });
  });
  test("done when the day is on-chain, and says who wrote it", () => {
    expect(decide({ ...base, nextDay: 20794, slot: { day: 20793, status: 0, flags: 2 } })).toEqual({ kind: "done", by: "cre" });
    expect(decide({ ...base, nextDay: 20794, slot: { day: 20793, status: 0, flags: 3 } })).toEqual({ kind: "done", by: "cre" });
    expect(decide({ ...base, nextDay: 20794, slot: { day: 20793, status: 3, flags: 0 } })).toEqual({ kind: "done", by: "carried" });
    expect(decide({ ...base, nextDay: 20794, slot: { day: 20793, status: 0, flags: 0 } })).toEqual({ kind: "done", by: "other" });
  });
  test("an index that starts later is not started; an index behind is filled oldest first", () => {
    expect(decide({ ...base, nextDay: 20800, hasFirst: false, firstDay: 20800 })).toEqual({ kind: "not_started", firstDay: 20800 });
    expect(decide({ ...base, nextDay: 20791 })).toEqual({ kind: "fill", day: 20791 });
  });
});
