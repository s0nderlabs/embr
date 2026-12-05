// Local JSONL sink for embr alerts: one line per incident open/resolve, written BEFORE the Telegram
// send and whether or not Telegram works, so a local reader (a Claude session's Monitor, `tail -f`)
// sees every alert even when the bot is down.
//
//   {"ts":"2026-12-07T02:00:12Z","kind":"open","id":"FIX_LATE:H100:2026-12-06","text":"...","host":"box"}
//
// Path: EMBR_ALERT_LOG, else ~/.local/state/embr/alerts.jsonl on the Mac and
// /var/lib/embr/alerts/alerts.jsonl on the box. ops/alerts/pull-box-log.sh copies the box's lines
// into the Mac file every 5 min (launchd xyz.s0nderlabs.embr-alerts-pull).

import { appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export type AlertKind = "open" | "resolve" | "test";

export interface AlertLine {
  ts: string;
  kind: AlertKind;
  id: string;
  text: string;
  host: string;
}

export function alertLogPath(env: Record<string, string | undefined> = process.env, platform: string = process.platform): string {
  if (env.EMBR_ALERT_LOG) return env.EMBR_ALERT_LOG;
  return platform === "darwin" ? join(homedir(), ".local/state/embr/alerts.jsonl") : "/var/lib/embr/alerts/alerts.jsonl";
}

/** Append one line (a single write, so concurrent appenders never interleave). Never throws. */
export function appendAlert(line: Omit<AlertLine, "ts"> & { ts?: string }, path: string = alertLogPath()): boolean {
  const rec: AlertLine = { ts: line.ts ?? new Date().toISOString().replace(/\.\d{3}Z$/, "Z"), kind: line.kind, id: line.id, text: line.text, host: line.host };
  try {
    mkdirSync(dirname(path), { recursive: true });
    appendFileSync(path, `${JSON.stringify(rec)}\n`);
    return true;
  } catch (e) {
    console.error(`alert log not written (${path}): ${String((e as Error).message).slice(0, 200)}`);
    return false;
  }
}
