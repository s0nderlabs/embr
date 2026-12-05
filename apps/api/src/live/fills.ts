// Phoenix taker fills read from a confirmed transaction. Phoenix writes its fill events through
// a self-CPI log instruction, not text logs, so the measure is the market's own vaults: for every
// Phoenix Swap (tag 0) instruction, top level or CPI, diff the pre and post balances of the
// market's base and quote vaults (instruction accounts 6 and 7). Only a taker swap moves them in
// these transactions, and they are untouched by whatever the embr program does with the bought
// tokens afterwards (stream_out burns them from the buyer's ATA, buy_and_deliver moves them out of
// the exec account), so daily, intent and agent buys all show up. Buy = base vault down, quote
// vault up (quote includes any taker fee). Price = quote per whole token.
import { base58Decode } from "@embr/phoenix";
import { type RawIx, type RawTokenBalance, type RawTx, txAccountKeys } from "./rpc";

export const PHOENIX_ID = "PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY";
const U = 1_000_000n;

export interface SwapFill {
  market: string;
  trader: string;
  takerSide: "buy" | "sell";
  /** Base atoms (6 dp). */
  size: bigint;
  /** Quote atoms paid (buy) or received (sell). */
  quote: bigint;
  /** Micro-dollars per token, rounded down. */
  price: bigint;
  signature: string;
  slot: number;
  ts: number;
}

function balanceOf(list: RawTokenBalance[] | null | undefined, index: number): bigint {
  const b = (list ?? []).find((x) => x.accountIndex === index);
  return b ? BigInt(b.uiTokenAmount.amount) : 0n;
}

/** All Phoenix Swap fills in a transaction (several swaps on one market are netted per market). */
export function swapFills(tx: RawTx): SwapFill[] {
  if (!tx.meta || tx.meta.err) return [];
  const keys = txAccountKeys(tx);
  const ixs: RawIx[] = [...tx.transaction.message.instructions];
  for (const inner of tx.meta.innerInstructions ?? []) ixs.push(...inner.instructions);
  const seen = new Map<string, SwapFill>();
  for (const ix of ixs) {
    if (keys[ix.programIdIndex] !== PHOENIX_ID) continue;
    let data: Uint8Array;
    try {
      data = base58Decode(ix.data);
    } catch {
      continue;
    }
    if (data[0] !== 0 || ix.accounts.length < 9) continue; // Swap only
    const market = keys[ix.accounts[2]!]!;
    const trader = keys[ix.accounts[3]!]!;
    const baseVault = ix.accounts[6]!;
    const quoteVault = ix.accounts[7]!;
    if (seen.has(market)) continue;
    // vault deltas, signed from the taker's side: base out of the vault = the taker bought
    const db = balanceOf(tx.meta.preTokenBalances, baseVault) - balanceOf(tx.meta.postTokenBalances, baseVault);
    const dq = balanceOf(tx.meta.postTokenBalances, quoteVault) - balanceOf(tx.meta.preTokenBalances, quoteVault);
    if (db === 0n) continue;
    const size = db < 0n ? -db : db;
    const quote = dq < 0n ? -dq : dq;
    seen.set(market, {
      market,
      trader,
      takerSide: db > 0n ? "buy" : "sell",
      size,
      quote,
      price: (quote * U) / size,
      signature: tx.transaction.signatures[0]!,
      slot: tx.slot,
      ts: tx.blockTime ?? Math.floor(Date.now() / 1000),
    });
  }
  return [...seen.values()];
}
