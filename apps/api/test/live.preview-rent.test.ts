// POST /v1/preview counts rent the way the cluster charges it: the real rent-exempt minimums read
// from the RPC (devnet is cheaper than the classic formula), and no new token account when the
// signing wallet (optional owner) already holds that mint.
import { describe, expect, test } from "bun:test";
import { createLiveApp } from "../src/live/app";
import { EvidenceCache } from "../src/live/evidence";
import { Relay } from "../src/live/relay";
import type { Rpc } from "../src/live/rpc";
import { ata } from "@embr/client/src/pda";
import { OWNER, SERIES, VIEW, scenarioState } from "./live.helpers";

// devnet's answers on Dec 8 2026 for 165 (token account), 237 (Position) and 224 (Intent) bytes
const RENT: Record<number, number> = { 165: 754_475, 237: 939_875, 224: 906_400 };

const st = scenarioState();
const se = st.seriesByAddr.get(SERIES)!;
// OWNER's associated Long account exists; every other account does not
const ownerLongAta = ata(OWNER, se.longMint);
st.rpc = {
  call: async (_m: string, p: unknown[]) => RENT[p[0] as number],
  getMultipleAccounts: async (xs: string[]) => xs.map((x) => (x === ownerLongAta ? { pubkey: x, data: new Uint8Array(165), owner: "", lamports: 1n } : null)),
} as unknown as Rpc;
const app = createLiveApp({
  st,
  relay: new Relay(st, { wsUrl: null, webBase: VIEW.webBase }),
  faucet: null,
  evidence: new EvidenceCache((async () => new Response("nope", { status: 404 })) as unknown as typeof fetch),
  view: VIEW,
  keepaliveSecs: 1,
});
const post = (body: unknown) => app.request("/v1/preview", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const buy = { kind: "trade", series: SERIES, side: "long", action: "buy", q: "1000000", daily: true };

describe("preview rent", () => {
  test("no owner: a new token account plus the position, at the cluster's rent", async () => {
    expect((await (await post(buy)).json()).rentLamports).toBe(String(754_475 + 939_875));
  });
  test("an owner who holds the mint pays only the position", async () => {
    expect((await (await post({ ...buy, owner: OWNER })).json()).rentLamports).toBe("939875");
  });
  test("a view (tokens, no position) by a holder costs no rent", async () => {
    expect((await (await post({ ...buy, daily: false, owner: OWNER })).json()).rentLamports).toBe("0");
  });
  test("an owner who lacks the mint pays the token account too", async () => {
    expect((await (await post({ ...buy, owner: "11111111111111111111111111111111" })).json()).rentLamports).toBe(String(754_475 + 939_875));
  });
  test("intent: the intent account at the cluster's rent", async () => {
    const r = await (await post({ kind: "intent", series: SERIES, side: "long", q: "1000000", maxPrice: "4650000", expiry: 4_000_000_000, owner: OWNER })).json();
    expect(r.rentLamports).toBe("906400");
  });
  test("a malformed owner is a 400", async () => {
    const r = await post({ ...buy, owner: "not an address!" });
    expect(r.status).toBe(400);
    expect((await r.json()).message).toBe("owner must be a base58 address");
    // base58 alphabet and length but not 32 bytes: also refused
    expect((await post({ ...buy, owner: "1".repeat(44) })).status).toBe(400);
  });
  test("the rent table is read once and kept on the state", () => {
    expect(st.rent).toEqual({ ata: 754_475n, position: 939_875n, intent: 906_400n });
  });
});
