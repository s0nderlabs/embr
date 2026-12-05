#!/usr/bin/env bun
// embr reader: hourly cloud reads, daily fix + evidence, standby poster.
//
//   bun src/main.ts run                                  daemon: hourly loop + daily job
//   bun src/main.ts hour                                 one hourly pass now
//   bun src/main.ts daily --day D [--no-publish] [--no-post] [--no-wait] [--gpus H100,B200]
//   bun src/main.ts import-archive --from D --to D       archived pages -> stored lines
//   bun src/main.ts backfill --day D [daily flags]       import D-7..D from the archive, then daily D
//   bun src/main.ts seed-import --from D --to D [--publish]   history: import + compute (seeded evidence)
//   bun src/main.ts publish-dir --dir X [--seed-check]       upload <X>/<day>/<GPU>.json evidence files
//   bun src/main.ts publish-method                       PUT /method.json
//   bun src/main.ts status                               heartbeat + last daily
//   bun src/main.ts live                                 today's provisional values (writes EMBR_LIVE_STATE when set)
//
// Env: EMBR_DATA_DIR (default /var/lib/embr/readings), EMBR_RPC_URL (else Keychain Helius, else
// public devnet), EMBR_FILES_BASE, EMBR_FILES_TOKEN (else Keychain embr.files-put-token),
// EMBR_POSTER_KEY (default ~/.config/embr/keys/poster-standby.json), EMBR_ADDRESSES,
// EMBR_FIRST_DAY (daemon never runs a daily job for an earlier day; default 2026-12-06),
// EMBR_LIVE_STATE (today's provisional values for the live API, e.g. /var/lib/embr/reader/live.json).

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { canonical, dayIdOf, dayOfId, dayOfTs, GPUS, methodObject, sha256Hex, verifyEvidence, type GpuId } from "@embr/sources";
import { importArchive } from "./archive";
import { filesToken, loadConfig, REPO_ROOT } from "./config";
import { buildDay } from "./daily";
import { runHour } from "./hourly";
import { runDaily } from "./job";
import { liveState, writeLive } from "./live";
import { log, warn } from "./log";
import { publishEvidence, putFile } from "./publish";
import { dailyDue, hourlyDue, hourStart, pickMinute, sleepMs } from "./schedule";
import { Store, writeAtomicFile } from "./store";

const { values: a, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    day: { type: "string" },
    from: { type: "string" },
    to: { type: "string" },
    gpus: { type: "string" },
    "no-publish": { type: "boolean", default: false },
    "no-post": { type: "boolean", default: false },
    "no-wait": { type: "boolean", default: false },
    publish: { type: "boolean", default: false },
    seeded: { type: "boolean", default: false },
    dir: { type: "string" },
    "seed-check": { type: "boolean", default: false },
  },
});

const cfg = loadConfig();
const store = new Store(cfg.dataDir);
const cmd = positionals[0] ?? "status";
const gpus = (a.gpus ? a.gpus.split(",") : [...GPUS]) as GpuId[];
for (const g of gpus) if (!(GPUS as readonly string[]).includes(g)) throw new Error(`unknown gpu ${g}`);
const firstDay = process.env.EMBR_FIRST_DAY ?? "2026-12-06";
const now = () => Math.floor(Date.now() / 1000);

function need(v: string | undefined, name: string): string {
  if (!v) throw new Error(`--${name} YYYY-MM-DD required`);
  dayIdOf(v);
  return v;
}

async function daemon() {
  log(`reader daemon: data ${cfg.dataDir}, files ${cfg.filesBase}, first daily day ${firstDay}, live ${cfg.livePath ?? "off"}`);
  writeLive(store, cfg.livePath);
  let liveDay = dayOfTs(now());
  let curHour = -1;
  let minute = 0;
  let hourBusy = false;
  let dailyBusy = false;
  let lastDone = store.lastDailyDone();
  for (;;) {
    const t = now();
    const h = hourStart(t);
    if (dayOfTs(t) !== liveDay) {
      // new UTC day: replace yesterday's provisional value before the first read of today lands
      liveDay = dayOfTs(t);
      writeLive(store, cfg.livePath, t);
    }
    if (h !== curHour) {
      curHour = h;
      minute = pickMinute();
      log(`hour ${new Date(h * 1000).toISOString().slice(0, 13)}: read at minute ${minute}`);
    }
    const read = store.lines(dayOfTs(t)).some((l) => l.src === "live" && l.fetched_at >= h && l.fetched_at < h + 3600);
    const due = hourlyDue(t, read, minute);
    if (due !== null && t >= due && !hourBusy) {
      hourBusy = true;
      runHour(store)
        .catch((e) => warn(`hourly failed: ${String(e)}`))
        .finally(() => {
          // also after a failed pass: the file then reflects whatever reads did get stored
          writeLive(store, cfg.livePath);
          hourBusy = false;
        });
    }
    const lastDoneId = lastDone ? dayIdOf(lastDone) : dayIdOf(firstDay) - 1;
    const dd = dailyDue(t, lastDoneId, cfg.dailyAtMin);
    if (dd !== null && !dailyBusy && dd >= dayIdOf(firstDay)) {
      dailyBusy = true;
      const day = dayOfId(dd);
      log(`daily job for ${day}`);
      runDaily(store, cfg, day, { publish: true, post: true, wait: true })
        .then(() => (lastDone = day))
        .catch((e) => warn(`daily ${day} failed: ${String(e)}`))
        .finally(() => (dailyBusy = false));
    }
    const nextHourly = due ?? h + 3600 + 60;
    await new Promise((r) => setTimeout(r, Math.max(1000, sleepMs(t, nextHourly, 20_000))));
  }
}

switch (cmd) {
  case "run":
    await daemon();
    break;
  case "hour":
    await runHour(store);
    writeLive(store, cfg.livePath);
    break;
  case "live": {
    const s = liveState(store, now());
    if (cfg.livePath) writeAtomicFile(cfg.livePath, JSON.stringify(s));
    console.log(JSON.stringify(s, null, 1));
    break;
  }
  case "daily": {
    const day = need(a.day, "day");
    const r = await runDaily(store, cfg, day, { publish: !a["no-publish"], post: !a["no-post"], wait: !a["no-wait"], gpus, seeded: a.seeded });
    console.log(JSON.stringify(r, null, 1));
    break;
  }
  case "import-archive": {
    const r = importArchive(store, need(a.from, "from"), need(a.to, "to"));
    log(`imported ${r.added} pages (${r.skipped} already stored) over ${r.days.length} days`);
    writeLive(store, cfg.livePath);
    break;
  }
  case "backfill": {
    const day = need(a.day, "day");
    const from = dayOfId(dayIdOf(day) - 7);
    const r = importArchive(store, from, day);
    log(`backfill ${day}: imported ${r.added} archived pages from ${from} (${r.skipped} already stored)`);
    const rec = await runDaily(store, cfg, day, { publish: !a["no-publish"], post: !a["no-post"], wait: !a["no-wait"], gpus, seeded: a.seeded });
    console.log(JSON.stringify(rec, null, 1));
    break;
  }
  case "seed-import": {
    const from = need(a.from, "from");
    const to = need(a.to, "to");
    const r = importArchive(store, from, to);
    log(`seed-import: imported ${r.added} pages (${r.skipped} already stored)`);
    const token = a.publish ? filesToken() : null;
    if (a.publish && !token) throw new Error("no files PUT token");
    for (let d = dayIdOf(from); d <= dayIdOf(to); d++) {
      const day = dayOfId(d);
      for (const g of gpus) {
        const b = buildDay(store, g, day, { seeded: true });
        let pub = "";
        if (token && b.fix.action === "POST") {
          const p = await publishEvidence(day, g, b.evidence.text, { base: cfg.filesBase, token });
          pub = ` published=${p.kind}`;
        }
        log(`seed ${day} ${g}: ${b.fix.status} median=${b.fix.median_u} fresh=${b.fix.fresh} hash=${b.evidence.evidence_hash.slice(0, 16)}${pub}`);
      }
    }
    break;
  }
  case "publish-dir": {
    // Upload evidence files <dir>/<YYYY-MM-DD>/<GPU>.json, e.g. the seeded history written by
    // `bun run packages/sources/scripts/seed.ts --evidence <dir> --out <tmp>`. Each file must
    // verify as canonical; with --seed-check its hash must equal the committed seed point's hash.
    const dir = a.dir;
    if (!dir) throw new Error("--dir required");
    const token = filesToken();
    if (!token) throw new Error("no files PUT token");
    const seedHash = new Map<string, string>();
    for (const g of GPUS) {
      const f = join(REPO_ROOT, "packages", "sources", "seed", `${g}.json`);
      if (!existsSync(f)) continue;
      for (const p of (JSON.parse(readFileSync(f, "utf8")) as { points: { day: string; evidence_hash: string }[] }).points) seedHash.set(`${p.day}/${g}`, p.evidence_hash);
    }
    const counts: Record<string, number> = {};
    for (const day of readdirSync(dir).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort()) {
      for (const g of gpus) {
        const f = join(dir, day, `${g}.json`);
        if (!existsSync(f)) continue;
        const text = readFileSync(f, "utf8");
        const h = sha256Hex(new TextEncoder().encode(text));
        if (!verifyEvidence(text, h).ok) throw new Error(`${f} is not canonical evidence`);
        if (a["seed-check"] && seedHash.get(`${day}/${g}`) !== h) throw new Error(`${f}: hash ${h} does not match seed/${g}.json`);
        const r = await publishEvidence(day, g, text, { base: cfg.filesBase, token });
        counts[r.kind] = (counts[r.kind] ?? 0) + 1;
        if (r.kind !== "stored" && r.kind !== "unchanged") warn(`publish ${day} ${g}: ${r.kind}`, r);
      }
    }
    log("publish-dir done", counts);
    break;
  }
  case "publish-method": {
    const token = filesToken();
    if (!token) throw new Error("no files PUT token");
    const text = canonical(methodObject());
    const r = await putFile("/method.json", new TextEncoder().encode(text), { base: cfg.filesBase, token });
    log(`method.json: ${r.kind}`, r);
    break;
  }
  case "status": {
    const hb = join(cfg.dataDir, "heartbeat.json");
    console.log(existsSync(hb) ? readFileSync(hb, "utf8") : "no heartbeat yet");
    const last = store.lastDailyDone();
    console.log(last ? JSON.stringify(store.daily(last), null, 1) : "no daily job done yet");
    break;
  }
  default:
    throw new Error(`unknown command ${cmd}`);
}
