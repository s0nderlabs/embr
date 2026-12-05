# ops/daily: the judging-week check

One read-only pass over everything a judge can touch, twice a day during judging (Dec 9 to 15
2026) and on demand. It sends no transaction, prints no key and always reads devnet
(`EMBR_RPC_URL`, else Helius devnet from the Keychain, else public devnet; never the solana CLI's
global config).

```bash
bun ops/daily/check.ts            # run, append to daily.jsonl, alert on FAIL, exit 1 on any FAIL
bun ops/daily/check.ts --dry      # print only
bun ops/daily/check.ts --json     # also print the JSON record
bun test --cwd ops/daily          # unit tests (no network)
apps/keeper/node_modules/.bin/tsc -p ops/daily/tsconfig.json
```

## What it checks

| Id | PASS when |
|---|---|
| `fix:H100` `fix:H200` `fix:B200` | yesterday's (UTC) fix is on chain (CRE or standby); `files.embr.s0nderlabs.com/evidence/<day>/<GPU>.json` is canonical, its sha256 equals the on-chain evidence hash (and the `x-embr-sha256` header), and recomputing the day from the file's hourly readings (`apps/cre/embr-fix/verify.ts`, which runs `packages/sources` `computeDay`; the previous day's file proves HELD values) gives the on-chain value, status, n and fresh: **RECOMPUTE MATCH** |
| `demo:fresh` | dH100's newest fix is under 30 min old |
| `demo:month` | the live demo month has a series with both Phoenix markets set and Active |
| `demo:roll` | every earlier demo month is final (synced k = n), both markets tombstoned (or gone) and the keeper's Long/Short settled, 90 min after the month ended |
| `program:hash` | `ops/verify/check-deployed.sh` matches the newest `~/.cache/embr/verify/<commit>/executable-hash.txt` |
| `resolve:deployed` | embr-resolve (`res6ZAEg...`) is an upgradeable program with program data |
| `sol:<key>` | admin >= 2, keeper >= 0.15, faucet-op >= 0.1, poster-standby >= 0.02, agent-gas >= 0.05 SOL (WARN under 2x) |
| `api:health` `api:config` `mcp:auth` | `/health` ok and live, `/v1/config` names devnet + the program + tUSD, `POST /mcp` without a token answers 401 |

Statuses: PASS, WAIT (nothing due yet), WARN (look at it), FAIL. A fix before the first real day
(2026-12-06, first post ~00:45 UTC Dec 7) is WAIT "not posted yet"; a missing fix is WAIT until
01:00 UTC, WARN until 02:00 (CRE missed, standby posts at 01:30), then FAIL. A CARRIED or LATE day
is a WARN. A check that cannot run (RPC down) is a FAIL. Thresholds: `config.json`.

## Output

- stdout: one line per check (launchd: `~/Library/Logs/embr/daily.log`).
- `~/.local/state/embr/daily.jsonl` (`EMBR_DAILY_LOG`): one JSON record per run
  `{ts, host, ok, counts, fails, checks[]}`.
- Alert JSONL (`ops/alerts/alertlog.ts`, `~/.local/state/embr/alerts.jsonl`): `kind "open"`,
  id `DAILY_<CHECK>` (e.g. `DAILY_FIX_H100`, `DAILY_SOL_AGENT_GAS`) for every FAIL, and
  `kind "resolve"` when a check that failed on the previous run passes. No Telegram here: the
  alert checker owns Telegram.

## Schedule

launchd `xyz.s0nderlabs.embr-daily` (`ops/launchd/xyz.s0nderlabs.embr-daily.plist`): 08:30 and
20:30 WIB = 01:30 and 13:30 UTC (launchd uses the Mac's local time). Install or reload:
`ops/launchd/install.sh embr-daily`; run now: `launchctl kickstart gui/$(id -u)/xyz.s0nderlabs.embr-daily`;
status: `launchctl print gui/$(id -u)/xyz.s0nderlabs.embr-daily`.
