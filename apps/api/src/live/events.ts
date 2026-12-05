// Anchor event decoding from transaction logs. `emit!` writes "Program data: <base64>" where the
// first 8 bytes are the event discriminator. Only lines logged while the embr program is the
// innermost running program count (a CPI'd program could log its own "Program data:").
import * as gen from "@embr/client/src/generated";

export type EventName =
  | "AgentTrade" | "AllowanceCreated" | "AllowanceRevoked" | "AllowanceUpdated" | "ApprovalClosed" | "ApprovalExecuted" | "ApprovalRequested"
  | "Claimed" | "CreReportReceived" | "FaucetDripped" | "FaucetParamsSet" | "FixApplied" | "FixCarried" | "FixPosted" | "IntentCancelled"
  | "IntentCreated" | "IntentExecuted" | "IntentExpired" | "MarketsSet" | "PairMinted" | "PairRedeemed" | "PositionClosed" | "PositionOpened"
  | "SeriesListed" | "SettledTokens" | "Unstreamed";

export interface DecodedEvent {
  name: EventName;
  // biome-ignore lint: decoded struct from the generated codec
  data: any;
}

interface Entry {
  name: EventName;
  disc: ArrayLike<number>;
  decode: (b: Uint8Array) => unknown;
}

const E = (name: EventName, disc: ArrayLike<number>, dec: { decode: (b: Uint8Array) => unknown }): Entry => ({ name, disc, decode: (b) => dec.decode(b) });

const TABLE: Entry[] = [
  E("AgentTrade", gen.AGENT_TRADE_EVENT_DISCRIMINATOR, gen.getAgentTradeEventDecoder()),
  E("AllowanceCreated", gen.ALLOWANCE_CREATED_EVENT_DISCRIMINATOR, gen.getAllowanceCreatedEventDecoder()),
  E("AllowanceRevoked", gen.ALLOWANCE_REVOKED_EVENT_DISCRIMINATOR, gen.getAllowanceRevokedEventDecoder()),
  E("AllowanceUpdated", gen.ALLOWANCE_UPDATED_EVENT_DISCRIMINATOR, gen.getAllowanceUpdatedEventDecoder()),
  E("ApprovalClosed", gen.APPROVAL_CLOSED_EVENT_DISCRIMINATOR, gen.getApprovalClosedEventDecoder()),
  E("ApprovalExecuted", gen.APPROVAL_EXECUTED_EVENT_DISCRIMINATOR, gen.getApprovalExecutedEventDecoder()),
  E("ApprovalRequested", gen.APPROVAL_REQUESTED_EVENT_DISCRIMINATOR, gen.getApprovalRequestedEventDecoder()),
  E("Claimed", gen.CLAIMED_EVENT_DISCRIMINATOR, gen.getClaimedEventDecoder()),
  E("CreReportReceived", gen.CRE_REPORT_RECEIVED_EVENT_DISCRIMINATOR, gen.getCreReportReceivedEventDecoder()),
  E("FaucetDripped", gen.FAUCET_DRIPPED_EVENT_DISCRIMINATOR, gen.getFaucetDrippedEventDecoder()),
  E("FaucetParamsSet", gen.FAUCET_PARAMS_SET_EVENT_DISCRIMINATOR, gen.getFaucetParamsSetEventDecoder()),
  E("FixApplied", gen.FIX_APPLIED_EVENT_DISCRIMINATOR, gen.getFixAppliedEventDecoder()),
  E("FixCarried", gen.FIX_CARRIED_EVENT_DISCRIMINATOR, gen.getFixCarriedEventDecoder()),
  E("FixPosted", gen.FIX_POSTED_EVENT_DISCRIMINATOR, gen.getFixPostedEventDecoder()),
  E("IntentCancelled", gen.INTENT_CANCELLED_EVENT_DISCRIMINATOR, gen.getIntentCancelledEventDecoder()),
  E("IntentCreated", gen.INTENT_CREATED_EVENT_DISCRIMINATOR, gen.getIntentCreatedEventDecoder()),
  E("IntentExecuted", gen.INTENT_EXECUTED_EVENT_DISCRIMINATOR, gen.getIntentExecutedEventDecoder()),
  E("IntentExpired", gen.INTENT_EXPIRED_EVENT_DISCRIMINATOR, gen.getIntentExpiredEventDecoder()),
  E("MarketsSet", gen.MARKETS_SET_EVENT_DISCRIMINATOR, gen.getMarketsSetEventDecoder()),
  E("PairMinted", gen.PAIR_MINTED_EVENT_DISCRIMINATOR, gen.getPairMintedEventDecoder()),
  E("PairRedeemed", gen.PAIR_REDEEMED_EVENT_DISCRIMINATOR, gen.getPairRedeemedEventDecoder()),
  E("PositionClosed", gen.POSITION_CLOSED_EVENT_DISCRIMINATOR, gen.getPositionClosedEventDecoder()),
  E("PositionOpened", gen.POSITION_OPENED_EVENT_DISCRIMINATOR, gen.getPositionOpenedEventDecoder()),
  E("SeriesListed", gen.SERIES_LISTED_EVENT_DISCRIMINATOR, gen.getSeriesListedEventDecoder()),
  E("SettledTokens", gen.SETTLED_TOKENS_EVENT_DISCRIMINATOR, gen.getSettledTokensEventDecoder()),
  E("Unstreamed", gen.UNSTREAMED_EVENT_DISCRIMINATOR, gen.getUnstreamedEventDecoder()),
];

/** Decode one event payload (discriminator included). Null for an unknown discriminator. */
export function decodeEventBytes(b: Uint8Array): DecodedEvent | null {
  if (b.length < 8) return null;
  for (const t of TABLE) {
    let ok = true;
    for (let i = 0; i < 8; i++)
      if (b[i] !== t.disc[i]) {
        ok = false;
        break;
      }
    if (ok) {
      try {
        return { name: t.name, data: t.decode(b) };
      } catch {
        return null;
      }
    }
  }
  return null;
}

const INVOKE = /^Program (\w+) invoke \[\d+\]$/;
const DONE = /^Program (\w+) (success|failed)/;
const DATA = "Program data: ";

/** Events emitted by `programId`, in log order. */
export function parseProgramEvents(logs: readonly string[], programId: string): DecodedEvent[] {
  const stack: string[] = [];
  const out: DecodedEvent[] = [];
  for (const line of logs) {
    const inv = INVOKE.exec(line);
    if (inv) {
      stack.push(inv[1]!);
      continue;
    }
    const done = DONE.exec(line);
    if (done) {
      // pop back to (and including) the program that finished
      const i = stack.lastIndexOf(done[1]!);
      if (i >= 0) stack.length = i;
      continue;
    }
    if (line.startsWith(DATA) && stack[stack.length - 1] === programId) {
      const ev = decodeEventBytes(new Uint8Array(Buffer.from(line.slice(DATA.length), "base64")));
      if (ev) out.push(ev);
    }
  }
  return out;
}

/** Program error code (6000 + index) to the IDL error name: the client's typed list is the one source. */
export { programErrorName } from "@embr/client/src/decode";

/** Find "custom program error: 0x..." in logs or a simulation error object. */
export function customErrorCode(errOrLogs: unknown): number | null {
  const text = typeof errOrLogs === "string" ? errOrLogs : JSON.stringify(errOrLogs ?? "");
  const m = /custom program error: (0x[0-9a-fA-F]+)/.exec(text);
  if (m) return parseInt(m[1]!, 16);
  const c = /"Custom":(\d+)/.exec(text);
  return c ? Number(c[1]) : null;
}
