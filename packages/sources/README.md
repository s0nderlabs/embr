# @embr/sources

Cloud price readers, the daily fix formula, evidence files and the method hash for embr's GPU-hour index (H100, H200, B200). Plain-English method: [docs/METHOD.md](../../docs/METHOD.md).

No dependencies; runs on bun.

```ts
import { fetchPage, readPage, hourReading, computeDay, buildEvidence, PANELS, methodHash } from "@embr/sources";

const page = await fetchPage("lambda");          // one GET, 40 s timeout, one retry, sha256 of the bytes
const parsed = readPage(page);                    // { H100: { state, value_u, reason }, H200: ..., B200: ... }
const row = hourReading(page, parsed, "H100");    // what the keeper stores per hour

// at the end of UTC day d, with every hourly reading per cloud and yesterday's carry:
const { fix, carry } = computeDay("2026-12-06", PANELS.H100, readingsByCloud, yesterdayCarry);
// fix.values + fix.held_mask -> post_fix / on_report (panel order; bit i = values[i] is HELD),
// fix.median_u, fix.status (from the FRESH count, as the program derives it), fix.action ("POST" | "CARRY")
const ev = buildEvidence("H100", fix);            // ev.text (canonical JSON), ev.evidence_hash
```

| Script | What it does |
|---|---|
| `bun test` | parsers on archived pages (skipped if the archives are absent) and tiny fixtures, formula, canonical JSON, evidence and method hashes, fetch layer |
| `bun run scripts/live-check.ts` | fetch every cloud page now, print size, sha256 and prices; Verda daily-movement check |
| `bun run scripts/seed.ts` | re-parse the archived pages, recompute every day, write `seed/<GPU>.json` (all points `seeded: true`) |
| `bun run scripts/method.ts --json` | print the method object and method_hash |

Archive paths default to `~/.agate-index-logger/data` and the agate-1 backup; override with `EMBR_ARCHIVE_A` / `EMBR_ARCHIVE_C`. Raw pages are never copied into this repo.
