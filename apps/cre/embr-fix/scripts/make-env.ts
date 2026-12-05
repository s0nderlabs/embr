// Writes apps/cre/.env for `cre workflow simulate` WITHOUT printing secrets.
//   bun scripts/make-env.ts [--sol ~/.config/embr/keys/cre-sim-devnet.json] [--eth ~/.config/embr/keys/cre-sim-eth.hex]
// The EVM key is a throwaway the CLI requires. It does NOT set the workflow owner: simulate
// writes the placeholder 0xaa x20 there (observed, docs/CRE.md section 3).
import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { parseArgs } from "node:util";
import { randomBytes } from "node:crypto";
import bs58 from "bs58";

const { values: a } = parseArgs({
  options: {
    sol: { type: "string", default: "~/.config/embr/keys/cre-sim-devnet.json" },
    eth: { type: "string", default: "~/.config/embr/keys/cre-sim-eth.hex" },
  },
});
const p = (s: string) => s.replace(/^~/, homedir());
const sol = Uint8Array.from(JSON.parse(readFileSync(p(a.sol!), "utf8")));
if (sol.length !== 64) throw new Error("solana keypair must be 64 bytes");
if (!existsSync(p(a.eth!))) {
  writeFileSync(p(a.eth!), randomBytes(32).toString("hex") + "\n", { mode: 0o600 });
}
const eth = readFileSync(p(a.eth!), "utf8").trim();
const out = new URL("../../.env", import.meta.url);
writeFileSync(out, `CRE_SOLANA_PRIVATE_KEY=${bs58.encode(sol)}\nCRE_ETH_PRIVATE_KEY=0x${eth}\n`, { mode: 0o600 });
chmodSync(out, 0o600);
console.log(`wrote ${out.pathname} (secrets not shown)`);
