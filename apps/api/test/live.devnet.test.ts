// Real devnet replay (recorded Dec 5 2026 with `record:live --name devnet-series`): the first
// demo month listed by ops, its two Phoenix markets with the keeper's quotes, and the real
// transactions (faucet drips, the CRE on_report fix, list_series, set_markets, mint_pair) fed
// through the relay exactly as the WebSocket path does, with no network.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { decodeProgramAccounts } from "../src/live/chain";
import { Relay } from "../src/live/relay";
import type { RawTx, RpcAccount } from "../src/live/rpc";
import { LiveState } from "../src/live/state";
import * as V from "../src/live/views";
import { FIX, PROGRAM_ID, VIEW } from "./live.helpers";

const rec = JSON.parse(readFileSync(join(FIX, "devnet-series-accounts.json"), "utf8")) as { slot: number; accounts: { pubkey: string; owner: string; lamports: string; data: string }[]; markets: { pubkey: string; data: string }[] };
const txs = (JSON.parse(readFileSync(join(FIX, "devnet-series-txs.json"), "utf8")) as { txs: RawTx[] }).txs.sort((a, b) => a.slot - b.slot);
const toAcc = (a: { pubkey: string; owner?: string; lamports?: string; data: string }): RpcAccount => ({ pubkey: a.pubkey, owner: a.owner ?? "", lamports: BigInt(a.lamports ?? 0), data: new Uint8Array(Buffer.from(a.data, "base64")) });
const SERIES = "GaHhsGg4umnDJqAonKMrPTwLZswtKeRh7X8EgxMhFQae";
const T = 1796487600; // shortly after the recording

function state(): LiveState {
  const st = new LiveState({ programId: PROGRAM_ID, now: () => T });
  st.applySnapshot(decodeProgramAccounts(rec.accounts.map(toAcc)));
  for (const m of rec.markets) st.applyMarketAccount(m.pubkey, toAcc(m).data);
  return st;
}

describe("recorded devnet demo month", () => {
  test("Series decodes: dH100 October 2026, seeded band, both markets set", () => {
    const st = state();
    const se = st.seriesByAddr.get(SERIES)!;
    expect(se.month).toBe(24321);
    expect(se.n).toBe(31);
    expect(se.daySecs).toBe(600);
    expect(se.bandGrade).toBe("seeded");
    expect(se.floor).toBe(1_900_000n);
    expect(se.cap).toBe(7_650_000n);
    expect(se.longMarket).toBe("13qDMcm37Ai5NCKh4rYeWVr8ZV7QASPCdU2F8Zd3yA6r");
    expect(se.shortMarket).toBe("9QR9hrqWxCorPfEAJhKmLzuxd8HmoyPTbZJLy8LAKBbY");
    const item = V.seriesItem(st, se, T)!;
    expect(item.gpu).toBe("dH100");
    expect(item.label).toBe("dH100 October 2026");
  });

  test("the keeper's Phoenix quotes decode into a two-sided Long book on TICK", () => {
    const st = state();
    const b = V.bookView(st, SERIES, "long", T)!;
    expect(b.bids.length).toBeGreaterThan(0);
    expect(b.asks.length).toBeGreaterThan(0);
    for (const l of [...b.bids, ...b.asks]) {
      expect(BigInt(l.price) % 10_000n).toBe(0n);
      expect(BigInt(l.size) % 10_000n).toBe(0n);
    }
    expect(BigInt(b.asks[0]!.price)).toBeGreaterThan(BigInt(b.bids[0]!.price));
  });

  test("relay replay of the real transactions gives the contract's SSE events", async () => {
    const st = state();
    const relay = new Relay(st, { wsUrl: null, webBase: VIEW.webBase });
    const before = relay.ring.length;
    const types: string[] = [];
    for (const tx of txs) for (const e of await relay.ingestTx(tx, { refresh: false })) types.push(e.ev.type);
    expect(types).toEqual(["faucet_dripped", "faucet_dripped", "fix_posted", "series_listed", "demo_rollover", "markets_set", "pair_minted"]);
    const fix = relay.ring.find((e) => e.ev.type === "fix_posted")!;
    expect(fix.ev).toMatchObject({ gpu: "dH100", day: 20727, value: "3820000", writer: "cre", status: "full" });
    expect(fix.id.split(":")[1]).toBe(fix.ev.signature);
    const listed = relay.ring.find((e) => e.ev.type === "series_listed")!;
    expect(listed.ev).toMatchObject({ series: SERIES, gpu: "dH100", month: 24321, floor: "1900000", cap: "7650000", bandGrade: "seeded" });
    expect(relay.ring.length - before).toBe(types.length);
    // replaying the same transactions again adds nothing (processed set)
    for (const tx of txs) await relay.ingestTx(tx, { refresh: false });
    expect(relay.ring.length - before).toBe(types.length);
    expect(st.fixSignature("dH100", 20727)).toBe(fix.ev.signature);
  });
});
