// Shared fixtures for the live API tests. Base state = REAL devnet accounts recorded with
// `bun run --cwd apps/api record:live` (Config, Exec, 4 GpuIndex). On top of it, a demo month is
// built with the generated Codama encoders (byte-exact program layouts): the dH100 ring gets five
// posted days and one Series / Position / Intent / AgentAllowance / Approval are added. The Long
// market is a REAL Phoenix devnet market account (packages/phoenix fixture: one ask, 6 @ $4.60).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import {
  getAgentAllowanceEncoder,
  getApprovalEncoder,
  getGpuIndexDecoder,
  getGpuIndexEncoder,
  getIntentEncoder,
  getPositionEncoder,
  getSeriesEncoder,
} from "@embr/client/src/generated";
import { base58Encode } from "@embr/phoenix";
import type { Address } from "@solana/kit";
import { decodeProgramAccounts } from "../src/live/chain";
import type { RpcAccount } from "../src/live/rpc";
import { LiveState, loadSeeds } from "../src/live/state";

export const FIX = join(import.meta.dir, "fixtures/live");
export const PROGRAM_ID = "embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj";
export const MARKET = "EaRhxJPJ76Q6DmQqfoGFURp5UUsWu69VFz9fMim7iH9V";
const fake = (label: string) => base58Encode(new Uint8Array(createHash("sha256").update(`embr-live-test:${label}`).digest()));
export const SERIES = fake("series");
export const POSITION = fake("position");
export const INTENT = fake("intent");
export const ALLOWANCE = fake("allowance");
export const APPROVAL = fake("approval");
export const OWNER = "GxKxH7dd252ksDCC6Aw7DUFjmqPdu67jTykKMz36dWWC";
export const AGENT = fake("agent");
export const LONG_MINT = "HR3zuY4q4aaFV4SbVdM7EjbYEtu3bcmaX877j4Nrv12R";
export const SHORT_MINT = fake("short-mint");
export const DEFAULT = "11111111111111111111111111111111";

const z = (n: number) => new Uint8Array(n);

export interface Recorded {
  slot: number;
  accounts: RpcAccount[];
}

export function loadRecorded(): Recorded {
  const j = JSON.parse(readFileSync(join(FIX, "devnet-accounts.json"), "utf8")) as { slot: number; accounts: { pubkey: string; owner: string; lamports: string; data: string }[] };
  return { slot: j.slot, accounts: j.accounts.map((a) => ({ pubkey: a.pubkey, owner: a.owner, lamports: BigInt(a.lamports), data: new Uint8Array(Buffer.from(a.data, "base64")) })) };
}

export function marketBytes(): Uint8Array {
  return new Uint8Array(gunzipSync(readFileSync(join(import.meta.dir, "../../../packages/phoenix/test/fixtures/market-EaRhx-devnet.bin.gz"))));
}

export const DEMO = {
  epochTs: 1796486880,
  epochDay: 20727,
  daySecs: 600,
  values: [4_590_000, 4_600_000, 4_620_000, 4_550_000, 4_700_000],
};
/** 100 s into the 6th demo day: five days have ended and are posted. */
export const NOW = DEMO.epochTs + 5 * DEMO.daySecs + 100;

const acc = (pubkey: string, data: Uint8Array): RpcAccount => ({ pubkey, data, owner: PROGRAM_ID, lamports: 1_000_000n });

/** Recorded devnet accounts plus the synthetic demo month. */
export function scenarioAccounts(): RpcAccount[] {
  const rec = loadRecorded().accounts;
  const out: RpcAccount[] = [];
  let dh100 = "";
  for (const a of rec) {
    const isGpu = a.data.length === 5608;
    if (!isGpu) {
      out.push(a);
      continue;
    }
    const g = getGpuIndexDecoder().decode(a.data);
    const id = String.fromCharCode(...g.gpuId).replace(/\0+$/, "");
    if (id !== "dH100") {
      out.push(a);
      continue;
    }
    dh100 = a.pubkey;
    const ring = g.ring.map((f) => ({ ...f }));
    DEMO.values.forEach((v, i) => {
      const day = DEMO.epochDay + i;
      ring[day % 96] = {
        postedTs: BigInt(DEMO.epochTs + (i + 1) * DEMO.daySecs + 3),
        day,
        value: v,
        evidenceHash: new Uint8Array(32).fill(i + 1),
        status: 0,
        flags: i === 3 ? 0 : 2, // day 4 by the standby keeper, others by CRE
        n: 5,
        fresh: 5,
        pad: z(4),
      };
    });
    const data = getGpuIndexEncoder().encode({ ...g, hasFirst: 1, firstValue: DEMO.values[0]!, nextDay: DEMO.epochDay + 5, lastValue: DEMO.values[4]!, ring });
    out.push(acc(a.pubkey, new Uint8Array(data)));
  }
  if (!dh100) throw new Error("recorded fixture has no dH100 index");
  out.push(
    acc(
      SERIES,
      new Uint8Array(
        getSeriesEncoder().encode({
          gpuIndex: dh100 as Address, longMint: LONG_MINT as Address, shortMint: SHORT_MINT as Address, vault: DEFAULT as Address, longMarket: MARKET as Address, shortMarket: DEFAULT as Address,
          month: 2026 * 12 + 9, startDay: DEMO.epochDay, n: 31, startTs: BigInt(DEMO.epochTs), daySecs: DEMO.daySecs, floor: 2_250_000, cap: 9_200_000, x0: 4_590_000, bandGrade: 2,
          methodHash: z(32), k: 2, s: 9_190_000n, lastX: 4_600_000, ledger: 0n, nextPositionId: 1n, longInPositions: 10_000_000n, shortInPositions: 0n, bump: 255, vaultBump: 255,
          execLongTokBump: 255, execShortTokBump: 255, reserved: z(64),
        }),
      ),
    ),
  );
  out.push(
    acc(
      POSITION,
      new Uint8Array(
        getPositionEncoder().encode({
          series: SERIES as Address, owner: OWNER as Address, payee: OWNER as Address, rentPayer: OWNER as Address, id: 0n, nonce: 7n, side: 0, daily: true, closed: false, openedK: 2,
          q: 10_000_000n, paid: 24_012_903n, bump: 255, reserved: z(64),
        }),
      ),
    ),
  );
  out.push(
    acc(
      INTENT,
      new Uint8Array(
        getIntentEncoder().encode({
          owner: OWNER as Address, series: SERIES as Address, rentPayer: OWNER as Address, nonce: 3n, positionNonce: 9n, side: 0, q: 4_000_000n, triggerKind: 1, triggerValue: 4_500_000,
          maxPrice: 4_650_000, daily: true, expiry: BigInt(NOW + 3600), createdDay: DEMO.epochDay + 5, escrow: 18_600_000n, bump: 255, reserved: z(64),
        }),
      ),
    ),
  );
  out.push(
    acc(
      ALLOWANCE,
      new Uint8Array(
        getAgentAllowanceEncoder().encode({
          owner: OWNER as Address, agent: AGENT as Address, rentPayer: OWNER as Address, budget: 50_000_000n, spent: 5_000_000n, escrow: 45_000_000n, capPerTrade: 10_000_000n,
          tradesPerDay: 3, tradesToday: 1, dayStartTs: BigInt(NOW - 600), endTs: BigInt(NOW + 7 * 86400), createdTs: BigInt(NOW - 3600), bump: 255, reserved: z(64),
        }),
      ),
    ),
  );
  out.push(
    acc(
      APPROVAL,
      new Uint8Array(
        getApprovalEncoder().encode({
          allowance: ALLOWANCE as Address, series: SERIES as Address, rentPayer: AGENT as Address, nonce: 1n, side: 0, q: 3_000_000n, maxPrice: 4_700_000, daily: true,
          expiresTs: BigInt(NOW + 900), bump: 255, reserved: z(64),
        }),
      ),
    ),
  );
  return out;
}

export function scenarioState(now = NOW): LiveState {
  const st = new LiveState({ programId: PROGRAM_ID, now: () => now, seeds: loadSeeds(join(import.meta.dir, "../../../packages/sources/seed")) });
  st.applySnapshot(decodeProgramAccounts(scenarioAccounts()));
  st.applyMarketAccount(MARKET, marketBytes());
  return st;
}

export function loadTx(name: string) {
  return JSON.parse(readFileSync(join(FIX, `${name}.json`), "utf8"));
}

export const VIEW = {
  evidenceBase: "https://files.embr.s0nderlabs.com/evidence",
  publicRpcHttp: "https://api.devnet.solana.com",
  publicRpcWs: "wss://api.devnet.solana.com",
  publicRpcFallbackHttp: "https://api.devnet.solana.com",
  publicRpcFallbackWs: "wss://api.devnet.solana.com",
  privyAppId: "cmxacvilz01j60hjmqavbv4cx",
  turnstileSiteKey: null,
  mcpUrl: "https://api.embr.s0nderlabs.com/mcp",
  webBase: "https://embr.s0nderlabs.com",
  ourAddresses: [],
};
