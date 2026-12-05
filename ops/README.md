# ops (devnet)

Scripts that set up and run embr on devnet. Every script is safe to re-run: it reads chain state
first and only sends what is missing. Public addresses and signatures land in the address book:
`addresses.devnet.json` (committed, pubkeys only) is the read-only seed, and the live copy lives in
`EMBR_STATE_DIR` (default `/var/lib/embr/keeper` on Linux, this `ops/` dir elsewhere, so on the Mac
the live book IS the committed file). `EMBR_ADDRESSES` overrides the live path. Keys live in `~/.config/embr/keys/` (chmod 600)
and are never printed. RPC: `EMBR_RPC_URL`, else Helius devnet from the macOS keychain
(`embr.helius-api-key`), else the public devnet RPC.

| Script | What it does |
|---|---|
| `bun ops/bootstrap.ts` | keys (keeper, faucet-op, poster-standby, tusd-mint) + small funding from admin; tUSD keypair mint with Metaplex metadata ("embr test dollar", tUSD), mint authority -> config PDA; `initialize`; `set_roles` (faucet operators, CRE mock forwarder authority, simulator transmitter, owner and name); faucet params; `register_gpu` H100/H200/B200 (real clock) and dH100 (600 s demo clock from 2026-10-01); keeper tUSD float via `mint_float`. CRE roles get the mock values only while unset on chain; once set (e.g. the production forwarder) a re-run keeps them, `--set-roles` forces the mock values back. `--dry` sends and writes nothing, and works before any key exists |
| `bun ops/tombstone-market.ts [market...]` | full Phoenix tombstone (cancel + withdraw, retire + evict, Paused/Closed/Tombstoned), rent back to the admin. Default: the Dec 5 proof market |
| `bun ops/crank-anyone.ts [--key k]` | `claim_many` for every open position with at least $0.01 claimable, from any funded key |
| `bun ops/test-claim.ts` | test wallet: faucet drip, a Phoenix buy of 1 Long from the keeper's asks + `stream_out`, `mint_pair` + `stream_out` Short, then waits for the keeper's crank to pay |

The keeper (`apps/keeper`, `bun apps/keeper/src/main.ts`) runs the demo clock (posts dH100 fixes
from the H100 seed every 600 s, lists months, creates and rolls their Phoenix markets), the maker,
the crank and the intent executor. Config by env: see `apps/keeper/src/env.ts`.

Demo month mints and markets use `createAccountWithSeed` addresses (base = keeper for mints, admin
for markets; seeds `embr-dH100-<month>-L|S` and `embr-mkt-dH100-<month>-L|S`), so no extra
keypairs are stored and every step is idempotent.
