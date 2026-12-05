import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { alertLogPath, appendAlert } from "./alertlog";

describe("alert JSONL log", () => {
  test("path: env wins, else per platform", () => {
    expect(alertLogPath({ EMBR_ALERT_LOG: "/x/a.jsonl" }, "linux")).toBe("/x/a.jsonl");
    expect(alertLogPath({}, "linux")).toBe("/var/lib/embr/alerts/alerts.jsonl");
    expect(alertLogPath({}, "darwin")).toEndWith("/.local/state/embr/alerts.jsonl");
  });

  test("appends one parseable line per call, creating the directory", () => {
    const f = join(mkdtempSync(join(tmpdir(), "embr-alertlog-")), "sub", "alerts.jsonl");
    expect(appendAlert({ kind: "open", id: "FIX_LATE:H100:2026-12-06", text: "ALERT x", host: "box", ts: "2026-12-07T02:00:00Z" }, f)).toBe(true);
    expect(appendAlert({ kind: "resolve", id: "FIX_LATE:H100:2026-12-06", text: "resolved", host: "box" }, f)).toBe(true);
    const lines = readFileSync(f, "utf8").trimEnd().split("\n").map((l) => JSON.parse(l));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toEqual({ ts: "2026-12-07T02:00:00Z", kind: "open", id: "FIX_LATE:H100:2026-12-06", text: "ALERT x", host: "box" });
    expect(lines[1].kind).toBe("resolve");
    expect(lines[1].ts).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  });

  test("never throws on an unwritable path", () => {
    expect(appendAlert({ kind: "test", id: "T", text: "t", host: "mac" }, "/dev/null/nope/alerts.jsonl")).toBe(false);
  });
});
