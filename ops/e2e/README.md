# ops/e2e

`bun ops/e2e.ts` runs every one of the program's 33 instructions on devnet with a fresh test
wallet (and a fresh agent key) against the live dH100 demo series, prints each step with its
explorer link, and writes `last-run.json` here (steps, signatures, and a per-instruction
`coverage` map: `live`, `reference`, `deferred`, `skipped` or `failed`). A success counts
over any failure; a failure counts over a deferral or skip, before or after it. The exit code
is 1 when this invocation aborted or one of its own live steps failed (earlier invocations'
records do not count). The bookkeeping lives in `run-logic.ts` (`bun test ops/e2e`).

| Command | What it does |
|---|---|
| `bun ops/e2e.ts --skip-trading` | everything except the three Phoenix CPI instructions (`execute_intent`, `agent_trade`, `approve_trade`), for a program binary that predates them |
| `bun ops/e2e.ts` | the same plus the three CPI paths (a fresh wallet, one more faucet drip) |
| `bun ops/e2e.ts --phase trading` | resumes the wallet of `last-run.json` and runs only the three CPI paths (no new faucet drip) |
| `bun ops/e2e.ts --phase final` | resumes the wallet once the demo month is final: `settle` (Long and Short kept for it) and `reclaim_position_rent` (the Short position kept open) |
| `bun ops/e2e.ts --phase check` | read-only: verifies the reference transactions and simulates the guards with the ops test wallet |
| `bun ops/e2e.ts --resume` | continues the last phase-all run with the same wallet, skipping steps that already passed (what they created is read back from `positions` in `last-run.json`; a step that failed is retried with fresh deadlines) |
| `--skip-admin` | skips the admin key's idempotent rewrites (`set_roles`, `set_faucet_params`, `set_posters`, `set_markets`) and the 0.01 tUSD `mint_float` |

`reference` means the instruction is not sent by the run because a real call would change the
live product (`initialize`, `register_gpu`, `list_series`, `post_fix`, `on_report`,
`carry_fix`): the script fetches the live system's own transaction, checks on chain that it
succeeded and carries that instruction, and simulates the fresh wallet calling it to show the
program refuses (NotAdmin, NotPoster, NotForwarder, DayNotEnded...). Their success and failure
paths are also covered in LiteSVM by `programs/embr/tests/test_failures.rs`.

Keys: the wallet and agent keys are written to `~/.config/embr/keys/e2e-*.json` (chmod 600) and
never printed; `last-run.json` stores only their file names. SOL: the faucet drop (0.02) plus a
0.03 SOL top-up from the keeper key when the wallet is below 0.04 SOL.
