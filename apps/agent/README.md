# @embr/agent: the AI agent door (hosted MCP server)

An AI assistant connects to embr with one URL per pairing and trades inside a capped pocket the
owner set up and signed on-chain. Same idea as a pocket: a budget, a cap per trade, a number of
trades per day and an end date, all enforced by the embr program (`agent_trade`,
`request_approval`). The server refuses early with the same rules, but the chain is the real guard.

Transport: MCP Streamable HTTP with the official `@modelcontextprotocol/sdk` (1.32.2,
`WebStandardStreamableHTTPServerTransport`, stateless, JSON responses) on `Bun.serve`.

## Tools (plain JSON results, `isError` on refusals)

| Tool | What it returns |
|---|---|
| `get_price(gpu)` | today's posted fix (price, status, writer CRE or standby, signature, evidence link) + a 30-day summary (min, max, mean, change, last 7). Before a GPU's first fix: `today: null` and a note that the history is seeded, not on-chain |
| `get_markets(gpu)` | open series: floor, cap, days applied, Long fair value and hard bounds, Phoenix book top for Long and Short, and what buying 1 GPU-hour daily costs now with worst / best case (bounds, not forecasts) |
| `my_pocket()` | the allowance read from the chain: budget, spent, left, cap per trade, trades per day and today (rolled by UTC day like the program), end time, pending approvals with links |
| `trade(series, side, q, max_price?, daily)` | within the caps: `agent_trade`, nonce `(1<<63) \| n`, returns the signature, the measured spend and where it went (always the OWNER). Above the cap or the daily count: `request_approval`, nonce `(3<<62) \| n`, returns `https://embr.s0nderlabs.com/approve/<id>`. Refused, nothing sent: pocket ended, escrow too small, month final, book cannot fill at max_price, bad amounts |
| `list_positions()` | the owner's open positions (who opened each: owner, agent, approved agent trade, from the nonce space) and Long / Short tokens held |

Units: GPU-hours in 0.01 steps, dollars per GPU-hour (tUSD, the devnet test dollar). `max_price`
defaults to the walked book price + 1% (rounded up to the cent).

## Pairing and keys

`POST /internal/pair {owner, ts, signature}` checks the owner's wallet signature (base58) over
the pairing message (`agentPairMessage(owner, ts)` in `src/proof.ts`, CONTRACT section 8):

```
embr agent pairing
owner: <owner address>
ts: <unix seconds>
```

`ts` must be within 300 s of the server clock and each signature is accepted once. It then makes
a FRESH ed25519 agent key for that owner (`<EMBR_AGENT_KEYS_DIR>/<owner>/<agent>.json`, mode 600)
and a 256-bit connector token, and returns `{agentPubkey, pairingId, mcpUrl}` with
`mcpUrl = <EMBR_MCP_PUBLIC_URL>/<token>`. Only `sha256(token)` is stored
(`<EMBR_AGENT_STATE_DIR>/pairings.json`, 600). The owner then signs
`createAgentAllowance(agentPubkey, budget, capPerTrade, tradesPerDay, endTs)` in the web app.

Why the signature: without it anyone could pair "for" any wallet and, through the per-owner cap,
evict that wallet's real (not yet funded) pairing or fill its slots. Now the cap and pruning only
ever touch pairings of a wallet that signed. Why still a fresh key per pairing: an agent key only
gains power from the owner's own `create_allowance` naming it, and re-pairing never hands out a
token for a key the owner already funded.

The pair endpoint fails closed: the server refuses to start without `EMBR_AGENT_PAIR_SECRET`
(16+ characters); a call needs that secret (sent as `x-embr-pair-secret`, constant-time compare)
AND a loopback TCP peer (the real socket address from `server.requestIP`, never
`X-Forwarded-For`) AND a valid owner signature. Per owner at most
`EMBR_AGENT_MAX_PAIRINGS_PER_OWNER` (10) pairings: the oldest unfunded one older than 15 minutes is
dropped (its key deleted; one batched allowance lookup per pair call); funded ones are never
dropped. Global cap: 200 new pairings per hour. The API adds a per-IP limit (10 per hour).

Fees and rent: the server gas key (`EMBR_AGENT_GAS_KEY_PATH`) pays network fees, the owner's token
account if missing, a daily Position's rent and an Approval's rent (refunded to it when the
Approval closes). Agent keys never hold SOL or tokens. Without a gas key `trade` answers `NotLive`.

## Endpoints

| Path | |
|---|---|
| `POST/GET/DELETE /mcp/<token>` | MCP (also `/mcp?token=` or `Authorization: Bearer`) ; unknown token = 401 |
| `POST /internal/pair` | pairing (secret + loopback + owner signature), for the API to proxy |
| `GET /health` | `{ok, pairings, gas}` |

## Run, test, prove

```bash
bun install                                   # repo root
bun test --cwd apps/agent                     # 70 tests: rules, tools on recorded devnet data, pairing + proof, MCP over HTTP
EMBR_AGENT_PORT=8795 EMBR_AGENT_PAIR_SECRET=<random> bun run apps/agent/src/main.ts
curl -s -XPOST 127.0.0.1:8795/internal/pair -H "x-embr-pair-secret: <random>" -d '{"owner":"<wallet>","ts":<now>,"signature":"<base58 sig of agentPairMessage>"}'
bun apps/agent/scripts/mcp-call.ts <mcpUrl with 127.0.0.1:8795>      # get_price, get_markets, my_pocket, list_positions
bun apps/agent/scripts/prove-trade.ts --mcp <mcpUrl> [--daily] [--approve] [--revoke]
bun apps/agent/scripts/record-fixtures.ts --owner <o> --agent <a> --approval <id>   # refresh test/fixtures/devnet.json
```

On the Mac the defaults are `~/.config/embr/keys/agent-gas.json` and `~/.config/embr/keys/agents/`
(keys and pairings), RPC from the keychain. `scripts/keygen.ts <path>` writes a new key and prints
only its public key.

## Deploy (the orchestrator runs it)

1. `install -d -m 700 -o embr -g embr /etc/embr/secrets/agents`; install the gas key as
   `/etc/embr/secrets/agent-gas.json` (600, embr).
2. `/etc/embr/embr-agent.env` from `deploy/embr-agent.env.template` (fill `__HELIUS_URL__` and a fresh
   `__AGENT_PAIR_SECRET__`).
3. `deploy/embr-agent.service` -> `/etc/systemd/system/`, `systemctl enable --now embr-agent`.
4. Caddy (api.embr.s0nderlabs.com): `handle /mcp* { reverse_proxy 127.0.0.1:8790 }` before the API
   catch-all. `/internal/*` must NOT be routed.
5. API (`apps/api/src/live/agentpair.ts`): `POST /v1/agent/pair` checks the body shape, limits
   calls per client IP (`EMBR_AGENT_PAIR_PER_IP_PER_HOUR`, 10), forwards `{owner, ts, signature}` to
   `EMBR_AGENT_URL` (`http://127.0.0.1:8790`) `/internal/pair` with `x-embr-pair-secret` and returns
   `{agentPubkey, pairingId, mcpUrl}` (CONTRACT section 5). The API env needs the same
   `EMBR_AGENT_PAIR_SECRET` (unset = the route answers 503). `EMBR_AGENT_PUBKEY` is gone.
