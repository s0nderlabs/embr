/*
  One way to do anything with money. Every call site passes the same MockAction it always did.

  Mock (lab): POST /v1/mock/action, exactly as before.
  Live (devnet): @embr/client builds the real transaction, the connected wallet signs it, the
  client sends it through the devnet RPC and waits for "confirmed".

  Either way the answer is { ok: true, signature, created? } or { ok: false, error, message },
  where `message` is one plain sentence a person can read. Never throws.
*/
import { getBase58Decoder } from "@solana/kit";
import {
  type ActionContext,
  agentPairMessage,
  type AgentPairResponse,
  type ActionResult,
  cancelIntent,
  cancelLimit,
  collect,
  configFromApi,
  createEmbrRpc,
  createIntent,
  describeWalletError,
  EmbrApiError,
  EmbrTxError,
  type EmbrRpc,
  type ErrorCode,
  exitPosition,
  type FaucetResponse,
  lockCost,
  lockIncome,
  type MockAction,
  buyLong,
  buyShort,
  redeemPair,
  mintPair,
  placeLimit,
  revokeAgentAllowance,
  sellLong,
  sellShort,
  setPayout,
  settleTokens,
  approveAgentTrade,
  createAgentAllowance,
  withdrawFills,
} from "@embr/client";
import { MOCK } from "../wallet/mode";
import { liveSigner } from "../wallet/store";
import { api, invalidate } from "./data";

export type ActOk = { ok: true; signature: string; created?: string };
export type ActErr = { ok: false; error: ErrorCode; message: string };
export type ActResult = ActOk | ActErr;

/** Steps a live transaction goes through, for a spinner line. */
export type ActStep = "preparing" | "simulating" | "signing" | "sent" | "confirmed" | "retrying";

/** The step, in the words a busy line shows. */
export const STEP_WORDS: Record<ActStep, string> = {
  preparing: "Getting it ready…",
  simulating: "Checking it will go through…",
  signing: "Waiting for your wallet…",
  sent: "Sending…",
  confirmed: "Done",
  retrying: "Trying again…",
};

/** True in a live build: a signature is a real devnet transaction worth linking. */
export const LIVE: boolean = !MOCK;

const NETWORK_HINT = "Your wallet would not sign for devnet. Set it to devnet (Phantom: Settings, Developer settings, Testnet mode) and try again.";

/** Plain words for the errors a person can actually hit. */
const SAY: Partial<Record<ErrorCode, string>> = {
  WalletRejected: "You closed the wallet before signing. Nothing happened.",
  InsufficientFunds: "Not enough in your wallet for this. Get test dollars and try again.",
  NotEnoughLiquidity: "There are not that many hours on offer right now. Try fewer hours.",
  PriceAboveMax: "The price moved before this could sign. Have another look.",
  SlippageTooHigh: "The price moved before this could sign. Have another look.",
  FillIncomplete: "Only part of this could be filled, so nothing was done. Try fewer hours.",
  RpcUnavailable: "The network did not answer in time. Check Yours before trying again.",
  BlockhashExpired: "This took too long to land, so nothing was done. Try again.",
  NotOwner: "This belongs to another wallet.",
  PositionClosed: "This is already closed.",
  IntentExpired: "This rule has already run out.",
  FaucetCooldown: "You already got test dollars today.",
  FaucetCapReached: "The faucet is busy right now. Try again later.",
  RateLimited: "Too many tries. Wait a minute and try again.",
  TurnstileFailed: "The check did not pass. Try again.",
  BookClosed: "This month does not take waiting orders. Buy at the price on offer instead.",
  NotTradeLot: "Orders go in whole hundredths of an hour. Change the hours and try again.",
};

const GENERIC = "That did not go through. Nothing was taken.";

export function sayError(code: ErrorCode | undefined, fallback?: string): string {
  return (code && SAY[code]) ?? fallback ?? GENERIC;
}

/**
 * A wallet refusing because it is on another network. The client sends through our devnet RPC, so
 * the wallet's network only matters if the wallet itself refuses to sign; there is no standard
 * error for that, so this only catches a refusal whose text names a network or chain.
 */
function wrongNetwork(text: string): boolean {
  return /(network|chain|cluster|devnet|testnet|mainnet)/i.test(text) && /(unsupported|not supported|wrong|mismatch|invalid|switch|unknown)/i.test(text);
}

/**
 * How wallets (and Privy: "User exited") say "the person closed it". The one copy in the app; the
 * client has its own in looksRejected() (packages/client/src/tx.ts) for errors thrown while signing.
 */
export const CLOSED = /reject|denied|cancel|declin|dismiss|closed|exited/i;
/** A network failure can also say "closed" or "cancelled": that is not the person closing a wallet. */
const NETWORK = /fetch|network|socket|connection|request|timeout|timed out/i;

/**
 * A wallet saying the person pressed Cancel: the code Phantom and Solflare give (4001), or their
 * words. "User rejected the request." has "request" in it, which the network guard below reads as
 * a network failure, so these are asked first.
 */
function refused(e: unknown, text: string): boolean {
  const code = typeof e === "object" && e !== null ? (e as { code?: unknown }).code : undefined;
  return code === 4001 || /user (rejected|denied|cancell?ed|declined)/i.test(text);
}

function fail(e: unknown): ActErr {
  // buildAndSend wraps any non-rejection wallet throw as SimulationFailed "signing failed: ..."
  if (e instanceof EmbrTxError && e.code === "SimulationFailed" && e.message.startsWith("signing failed") && wrongNetwork(e.message))
    return { ok: false, error: "SimulationFailed", message: NETWORK_HINT };
  // a closed wallet window that the client did not recognise as one arrives the same way
  if (e instanceof EmbrTxError && e.code === "SimulationFailed" && e.message.startsWith("signing failed") && CLOSED.test(e.message))
    return { ok: false, error: "WalletRejected", message: sayError("WalletRejected") };
  if (e instanceof EmbrTxError) return { ok: false, error: e.code, message: sayError(e.code) };
  if (e instanceof EmbrApiError) return { ok: false, error: e.code, message: sayError(e.code) };
  // Wallets throw all kinds of shapes: say what they said, readably.
  const text = describeWalletError(e);
  if (wrongNetwork(text)) return { ok: false, error: "Internal", message: NETWORK_HINT };
  if (refused(e, text) || (CLOSED.test(text) && !NETWORK.test(text))) return { ok: false, error: "WalletRejected", message: sayError("WalletRejected") };
  return { ok: false, error: "Internal", message: `${GENERIC} (${text})` };
}

/* ---- the chain side (live only) ------------------------------------------ */

/** The logged-in live wallet, checked to be the owner an action names: the signers, or the plain refusal. */
function mine(owner?: string, notYours = "This belongs to another wallet. Log in with that one."): NonNullable<ReturnType<typeof liveSigner>> | ActErr {
  const me = liveSigner();
  if (!me) return { ok: false, error: "NotOwner", message: "Log in first." };
  if (owner !== undefined && owner !== me.address) return { ok: false, error: "NotOwner", message: notYours };
  return me;
}

let rpcP: Promise<EmbrRpc> | null = null;
function rpc(): Promise<EmbrRpc> {
  rpcP ??= api.config().then((cfg) => createEmbrRpc(configFromApi(cfg)));
  rpcP.catch(() => (rpcP = null));
  return rpcP;
}

function liveRun(a: MockAction, ctx: ActionContext): Promise<ActionResult> {
  switch (a.type) {
    case "lockCost":
      return lockCost(ctx, { series: a.series, q: a.q, maxPrice: a.maxPrice, payee: a.payee });
    case "lockIncome":
      return lockIncome(ctx, { series: a.series, q: a.q, maxPrice: a.maxPrice, payee: a.payee });
    case "buyLong":
    case "buyShort":
      return (a.type === "buyLong" ? buyLong : buyShort)(ctx, { series: a.series, q: a.q, maxPrice: a.maxPrice, daily: a.daily ?? false, payee: a.payee });
    case "sellLong":
    case "sellShort":
      return (a.type === "sellLong" ? sellLong : sellShort)(ctx, { series: a.series, q: a.q, minPrice: a.minPrice });
    case "exitPosition":
      return exitPosition(ctx, { position: a.position });
    case "collect":
      return collect(ctx, { position: a.position });
    case "setPayout":
      return setPayout(ctx, { position: a.position, payee: a.payee });
    case "mintPair":
      return mintPair(ctx, { series: a.series, q: a.q });
    case "redeemPair":
      return redeemPair(ctx, { series: a.series, q: a.q });
    // a view held to the end of its month: paid at the month's final value (the book is closed by then)
    case "settleTokens":
      return settleTokens(ctx, { series: a.series, side: a.side, q: a.q });
    case "createIntent":
      return createIntent(ctx, {
        series: a.series,
        side: a.side,
        q: a.q,
        triggerKind: a.triggerKind,
        triggerValue: a.triggerValue,
        maxPrice: a.maxPrice,
        daily: a.daily ?? false,
        expiry: a.expiry,
      });
    case "cancelIntent":
      return cancelIntent(ctx, { intent: a.intent });
    case "createAgentAllowance":
      return createAgentAllowance(ctx, { agent: a.agent, budget: a.budget, capPerTrade: a.capPerTrade, tradesPerDay: a.tradesPerDay, endTs: a.endTs });
    case "revokeAgentAllowance":
      return revokeAgentAllowance(ctx, { allowance: a.allowance });
    case "approveAgentTrade":
      return approveAgentTrade(ctx, { approval: a.approval });
    // orders that wait in an open book (docs/CONTRACT.md 7.1)
    case "placeLimit":
      return placeLimit(ctx, { series: a.series, side: a.side, way: a.way, q: a.q, price: a.price, postOnly: a.postOnly ?? true });
    case "cancelLimit":
      return cancelLimit(ctx, { series: a.series, side: a.side, ...(a.orders ? { orders: a.orders } : {}) });
    case "withdrawFills":
      return withdrawFills(ctx, { series: a.series, side: a.side });
    default:
      // executeIntent and agentTrade are the keeper's and the agent's; forecasts are cut.
      // updateAgentAllowance is left out on purpose: the mock takes a new total budget, the
      // chain takes an amount to ADD (addBudget), and no screen changes an allowance yet.
      throw new EmbrTxError("BadParams", `${a.type} is not something a wallet does from this app`);
  }
}

/** What a finished action touches: refetch it so balances and lists are honest at once. */
const TOUCHED = ["positions:", "intents:", "holdings:", "activity:", "agent:", "book:", "exit:", "sale:", "orders:", "approval:"];
let later: number[] = [];
function refresh(): void {
  invalidate(...TOUCHED);
  // The API reads the chain a moment behind a transaction that has just landed, so the first read
  // can still show the old state (a cancelled order still listed, found in the Dec 7 devnet test).
  // Live events heal most lists; these two later looks cover the ones no event reports. Only the
  // newest action's pair is kept, so quick actions never pile timers up.
  for (const t of later) window.clearTimeout(t);
  later = MOCK ? [] : [2_500, 8_000].map((ms) => window.setTimeout(() => invalidate(...TOUCHED), ms));
}

/**
 * Do one action. `onStep` reports live progress (preparing, simulating, signing, sent, confirmed; STEP_WORDS has the words); the lab
 * answers at once and never calls it.
 */
export async function act(a: MockAction, opts: { onStep?: (s: ActStep) => void } = {}): Promise<ActResult> {
  try {
    if (MOCK) {
      const r = await api.mock.action(a);
      if (!r.ok) return { ok: false, error: r.error, message: sayError(r.error, r.message) };
      return { ok: true, signature: r.signature, ...(r.created ? { created: r.created } : {}) };
    }
    const me = mine("owner" in a ? a.owner : undefined);
    if ("ok" in me) return me;
    opts.onStep?.("preparing");
    const ctx: ActionContext = { rpc: await rpc(), signer: me.signer, send: { onStatus: (s) => opts.onStep?.(s) } };
    const r = await liveRun(a, ctx);
    return { ok: true, signature: r.signature, ...(r.created ? { created: r.created } : {}) };
  } catch (e) {
    return fail(e);
  } finally {
    refresh();
  }
}

/**
 * Collect from several positions. Live: ONE transaction (one wallet prompt) for all of them.
 * Lab: the mock takes one position per call, so it loops.
 */
export async function actCollect(owner: string, positions: string[], opts: { onStep?: (s: ActStep) => void } = {}): Promise<ActResult> {
  if (positions.length === 0) return { ok: false, error: "BadParams", message: "Nothing to collect yet." };
  if (MOCK) {
    let last: ActResult = { ok: false, error: "BadParams", message: GENERIC };
    let done = 0;
    for (const position of positions) {
      last = await act({ type: "collect", owner, position });
      // some may already have been collected: say so, never "nothing was taken"
      if (!last.ok) return done ? { ...last, message: `${done} of ${positions.length} collected. The rest did not go through; try again.` } : last;
      done++;
    }
    return last;
  }
  try {
    const me = mine(owner, "These belong to another wallet.");
    if ("ok" in me) return me;
    opts.onStep?.("preparing");
    const ctx: ActionContext = { rpc: await rpc(), signer: me.signer, send: { onStatus: (s) => opts.onStep?.(s) } };
    const r = await collect(ctx, { positions });
    return { ok: true, signature: r.signature };
  } catch (e) {
    return fail(e);
  } finally {
    refresh();
  }
}

/** How long a wallet gets to answer a request to sign a message. */
const SIGN_WAIT_MS = 60_000;
class WalletSilent extends Error {}

/**
 * Pair an agent with this wallet (docs/CONTRACT.md section 8). The wallet signs one plain message
 * (no transaction, nothing spent) that proves it is the owner; the API answers with a fresh agent
 * key and the connector link. The link carries the agent's secret and is given once.
 * Lab: the mock checks the shape and the clock only, so no wallet is asked.
 */
export async function pairAgent(owner: string): Promise<({ ok: true } & AgentPairResponse) | ActErr> {
  try {
    const ts = Math.floor(Date.now() / 1000);
    let signature = "lab-wallet-signs-nothing";
    if (!MOCK) {
      const me = mine(owner);
      if ("ok" in me) return me;
      // a wallet that never answers (a closed popup it did not report, a broken extension) must not
      // leave the sheet waiting for ever
      let timer = 0;
      const bytes = await Promise.race([
        me.signMessage(new TextEncoder().encode(agentPairMessage(owner, ts))),
        new Promise<never>((_, no) => {
          timer = window.setTimeout(() => no(new WalletSilent()), SIGN_WAIT_MS);
        }),
      ]).finally(() => window.clearTimeout(timer));
      signature = getBase58Decoder().decode(bytes);
    }
    const r = await api.agentPair({ owner, ts, signature });
    return { ok: true, ...r };
  } catch (e) {
    if (e instanceof WalletSilent) return { ok: false, error: "WalletRejected", message: "Your wallet did not answer in time. Close its window, then try again." };
    // the two refusals a retry can never fix say so in plain words
    if (e instanceof EmbrApiError && /\bts\b|window|clock/i.test(e.message))
      return { ok: false, error: e.code, message: "This device's clock is more than five minutes off, so the proof was refused. Set the clock and try again." };
    if (e instanceof EmbrApiError && /not live/i.test(e.message)) return { ok: false, error: e.code, message: "Agents are not switched on here yet. Try again later." };
    return fail(e);
  }
}

/** Test dollars and a little devnet SOL for fees (server-signed; once a day per wallet). */
export async function getTestDollars(wallet: string): Promise<{ ok: true; signature: string; tusd: string } | { ok: false; message: string; retryAt?: number }> {
  try {
    // Turnstile is off on the live API today (/v1/config turnstileSiteKey is null). If it is ever
    // turned on, render the widget when turnstileSiteKey is set and pass its token here.
    const r: FaucetResponse = await api.faucet({ wallet });
    if ("signature" in r) return { ok: true, signature: r.signature, tusd: r.tusd };
    const when = r.retryAt ? ` Next one ${new Date(r.retryAt * 1000).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })}.` : "";
    return { ok: false, message: `${sayError(r.error)}${when}`, ...(r.retryAt ? { retryAt: r.retryAt } : {}) };
  } catch (e) {
    return { ok: false, message: e instanceof EmbrApiError ? sayError(e.code, e.message) : GENERIC };
  } finally {
    invalidate("holdings:", "activity:");
  }
}
