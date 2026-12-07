# embr: daily price pipeline, alerts and the Mac standby

Who does what every day, what watches it, and how the Mac takes over if the AWS box dies.
Times are UTC (WIB = UTC+7). Devnet only.

## The daily pipeline

| When | Where | What |
|---|---|---|
| every hour, minute 1..30 | box, `embr-reader` | reads the 6 cloud pages once, stores one line per cloud in `/var/lib/embr/readings/days/<day>.jsonl` (sha256 + parse result, never the page body), writes `heartbeat.json` and `/var/lib/embr/reader/live.json` (today's provisional values, read by `embr-api` as `EMBR_READER_STATE`) |
| every hour, minute 45 (and 00:20) | Mac, launchd `xyz.s0nderlabs.embr-archive-sync` | `archive-sync.sh`: ships the Mac logger's completed hours (`~/.agate-index-logger/data`, yesterday and today) to the box's private `/var/lib/embr/archive` and imports them. Any hour the box missed is filled from the Mac's own read; an hour the box already has is skipped |
| 00:30 | box, `embr-reader` | daily job for D-1: compute each GPU, publish `files.embr.s0nderlabs.com/evidence/<D-1>/<GPU>.json` (write-once) |
| 00:45 (07:45 WIB) | Mac, launchd `xyz.s0nderlabs.embr-cre` | `ops/launchd/embr-cre-daily.sh`: `cre workflow simulate embr-fix --broadcast` recomputes the published files and writes the 3 fixes through the CRE forwarder into `embr::on_report`. Success is read on chain (`ops/alerts/fix-status.ts`); missing GPUs are retried every 5 min until 01:20. Telegram: one summary line, or `CRE_FAILED` |
| 01:30 | box, `embr-reader` standby | if a GPU's day is still missing: `post_fix` (or `carry_fix` when the day did not price) signed by `poster-standby` |
| 02:00 | box + Mac checkers | `FIX_LATE` if any real GPU still lacks D-1 |

The first real fix is day 2026-12-06 (index `first_day` 20793), posted on 2026-12-07 from 00:45.

## Alerts (Telegram bot @embr_alerts_3wbvz_bot, "embr alerts")

`ops/alerts/check.ts`, every 10 min, in two places:

- **box, primary**: systemd `embr-alerts.timer` -> `embr-alerts.service` (User=embr, env `/etc/embr/embr-alerts.env`, state `/var/lib/embr/alerts/state.json`). Install/update: `ops/alerts/deploy-box.sh`.
- **Mac, standby**: launchd `xyz.s0nderlabs.embr-alerts` (log `~/Library/Logs/embr/alerts.log`, state `~/.config/embr/alerts/state.json`). It reads the box checker's `lastRun` over ssh and stays quiet while it is under 25 min old; otherwise it runs every check itself and opens `CHECKER_DOWN`. When the box checker comes back, the Mac sends one "resolved" line and goes quiet again.

| Incident | Fires when |
|---|---|
| `FIX_LATE:<gpu>:<day>` | after 02:00 UTC, a real GPU has no fix for yesterday (or any earlier day since `first_day`) |
| `READER_STALE` | the reader's last hourly pass is older than 2 h |
| `KEEPER_STALE` | the demo index `dH100` has had no fix for 30 min |
| `LOW_SOL:<key>` | keeper < 0.15, faucet-op < 0.1, cre-sim < 0.03, poster-standby < 0.02 SOL |
| `API_DOWN` | `https://api.embr.s0nderlabs.com/health` not ok on 2 runs in a row |
| `CHECKER_DOWN` | (Mac only) the box checker has not run for 25 min, or the box is unreachable |

One message when an incident opens, one when it resolves (`state.json` de-duplicates). A check that
cannot run (RPC error, ssh down) neither opens nor resolves anything. Thresholds: `ops/alerts/config.json`.

Every open/resolve is also appended, before the Telegram send and whether or not it arrives, to a
local JSONL log: `{"ts","kind":"open"|"resolve","id","text","host"}` (`ops/alerts/alertlog.ts`,
`EMBR_ALERT_LOG`). Box: `/var/lib/embr/alerts/alerts.jsonl`. Mac: `~/.local/state/embr/alerts.jsonl`,
which holds the Mac standby's own lines plus the box's, copied every 5 min by launchd
`xyz.s0nderlabs.embr-alerts-pull` (`ops/alerts/pull-box-log.sh`, log `~/Library/Logs/embr/alerts-pull.log`).
A Telegram failure never loses state: the message waits in `state.json` `outbox` and is retried on
the next run (the run exits 1 while anything is queued).

```bash
bun ops/alerts/check.ts --dry        # evaluate now, print, send nothing
bun ops/alerts/check.ts --test       # send one test message
bun ops/alerts/check.ts --log-test   # append one {"kind":"test"} line to the JSONL log, no Telegram
bun ops/alerts/notify.ts "text"      # send any line
bun ops/alerts/fix-status.ts --day 2026-12-06   # which real GPUs have that day on chain
```

Secrets: bot token in the Mac Keychain `embr.telegram-alert-token` (account `token`), chat id in
`embr.telegram-alert-chat` (account `chat`); on the box only in `/etc/embr/embr-alerts.env` (600 root).

## Mac launchd jobs

`ops/launchd/install.sh` copies the four plists to `~/Library/LaunchAgents`, `launchctl bootstrap`s
them and prints their state (`launchctl print gui/$(id -u)/xyz.s0nderlabs.embr-cre`). Logs in
`~/Library/Logs/embr/` (`cre-<day>.log` per CRE day). The CRE, archive and alerts-pull jobs start through
`ops/launchd/run.ts` (bun), because launchd's `/bin/bash` is not allowed into `~/Documents`
("Operation not permitted") while bun is. The CRE time is local (07:45) and assumes the Mac stays on
WIB; if the Mac sleeps through 07:45, launchd runs the job on wake, and the box standby covers 01:30.

## Box down: Mac takeover

Signs: `CHECKER_DOWN` and `API_DOWN` from the Mac, `ssh ubuntu@13.229.2.221` times out.

```bash
ops/standby/takeover.sh      # reader daemon + live API on this Mac, tunnel, DNS swap
ops/standby/handback.sh      # DNS back to the box (A 13.229.2.221), stop the Mac copies
```

`takeover.sh`:

1. copies `/var/lib/embr/readings` from the box if it still answers, else imports the last 8 days
   from the Mac logger archive into `~/.config/embr/standby/readings`;
2. starts `apps/reader` (`run`, with `poster-standby` from `~/.config/embr/keys`, the Helius key and
   the files PUT token from the Keychain), so the 00:30 publish and 01:30 standby post still happen;
3. starts `apps/api` (`server-live.ts`) on `127.0.0.1:8797` with the box's settings and local paths
   (faucet key `~/.config/embr/keys/faucet-op.json`);
4. runs the named Cloudflare tunnel `embr-standby` (id `da6213f8-f253-487d-affb-58967e55aaac`,
   credentials `~/.cloudflared/<id>.json`) with an ingress for the hostname;
5. swaps `api.embr.s0nderlabs.com` from `A 13.229.2.221` (DNS only) to a proxied
   `CNAME <id>.cfargotunnel.com` (`ops/standby/dns.ts`, token from Keychain
   `embr.cloudflare-dns-token`, account `api-token`). TLS is Cloudflare's edge certificate, which
   covers `*.embr.s0nderlabs.com`;
6. checks `https://<host>/health` through Cloudflare (DNS over HTTPS, so a cached A record on the
   Mac cannot fake the check).

The keeper runs on the box (`embr-keeper`, since Dec 7). Never run two keepers at once. After the
DNS swap, `takeover.sh` stops AND disables it on the box if the box still answers, then starts a Mac
keeper from the box's address book (else the hourly snapshot `archive-sync.sh` keeps in
`~/.config/embr/standby/keeper-sync`, else the committed seed). If the box was unreachable and
comes back, run `handback.sh` before anything else: it keeps the Mac keeper on until the box answers,
stops it, copies its address book to the box and runs `systemctl enable --now embr-keeper`.
`deploy.sh` refuses to start the box keeper while a Mac standby keeper runs. The
box holds the Config admin key (`embr-admin-devnet`), which can list months and roll the demo but
can no longer upgrade the programs: both upgrade authorities moved to `embr-upgrade-devnet`
(`2i9qLGHkQ1Bgvf4iNLwp5WkcbUmRqEo3o6TFr4Jex4Ek`, Mac only, Keychain backup
`embr.upgrade-devnet-key`). The CRE job is on the Mac and does not depend on the box (it
reads the evidence from files.embr.s0nderlabs.com, a Cloudflare Worker). If the box comes back,
`handback.sh` checks it answers, points DNS back and stops the Mac copies; readings the Mac took are
also in the Mac logger archive, which `archive-sync.sh` keeps shipping to the box.

Rehearsal (does not touch the live record): `ops/standby/takeover.sh --test` runs the same steps on
`standby-test.embr.s0nderlabs.com` with one reader pass instead of the daemon;
`ops/standby/handback.sh --test` deletes that record and stops everything.

## Payouts do not depend on the keeper

`claim_many` is permissionless: any funded key can crank every open position and the money goes to
each position's stored payee. `bun ops/crank-anyone.ts --key <any funded keypair>` does it (see the
proof run in the lane report).
