// POST /v1/agent/pair {owner, ts, signature}: a thin proxy to the agent server on the same box
// (apps/agent, POST http://127.0.0.1:8790/internal/pair with x-embr-pair-secret). The agent server
// checks the owner's signature over "embr agent pairing\nowner: <owner>\nts: <ts>" (CONTRACT
// section 8); this side checks the body shape, limits pairing calls per client IP and maps the
// agent's answer to {agentPubkey, pairingId, mcpUrl}. No secret configured = 503 (fails closed).
import type { ErrorCode } from "@embr/client/src/types";
import { isAddress } from "./faucet";

export interface AgentPairOptions {
  /** Agent server base, default http://127.0.0.1:8790. */
  url: string;
  /** EMBR_AGENT_PAIR_SECRET, shared with the agent server. Null = pairing off (503). */
  secret: string | null;
  /** Pair calls per client IP per rolling hour. Default 10. */
  perIpPerHour?: number;
  fetch?: typeof fetch;
  /** Unix seconds (tests). */
  now?: () => number;
}

type Out = { status: 200 | 400 | 401 | 429 | 503; body: Record<string, unknown> };
const fail = (status: Out["status"], error: ErrorCode, message: string, extra: Record<string, unknown> = {}): Out => ({ status, body: { error, message, ...extra } });

export function createAgentPair(o: AgentPairOptions) {
  const f = o.fetch ?? fetch;
  const now = o.now ?? (() => Math.floor(Date.now() / 1000));
  const perIp = o.perIpPerHour ?? 10;
  const hits = new Map<string, number[]>();
  const base = o.url.replace(/\/+$/, "");

  return async function pair(raw: unknown, ip: string): Promise<Out> {
    const b = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
    if (!b || !isAddress(b.owner)) return fail(400, "BadRequest", "body must be {owner, ts, signature} with a base58 owner address");
    if (typeof b.ts !== "number" || !Number.isSafeInteger(b.ts)) return fail(400, "BadRequest", "ts must be the unix seconds in the signed pairing message");
    if (typeof b.signature !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{64,100}$/.test(b.signature)) return fail(400, "BadRequest", "signature must be the base58 signature of the pairing message");
    if (!o.secret) return fail(503, "Internal", "agent pairing is not live yet");

    const t = now();
    for (const [k, v] of hits) if (v[v.length - 1]! <= t - 3600) hits.delete(k);
    const mine = (hits.get(ip) ?? []).filter((x) => x > t - 3600);
    if (mine.length >= perIp) return fail(429, "RateLimited", "too many agent pairings from this address, try again later", { retryAt: mine[0]! + 3600 });
    mine.push(t);
    hits.set(ip, mine);

    let res: Response;
    try {
      res = await f(`${base}/internal/pair`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-embr-pair-secret": o.secret },
        body: JSON.stringify({ owner: b.owner, ts: b.ts, signature: b.signature }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      return fail(503, "Internal", "the agent server is not reachable right now");
    }
    let j: Record<string, unknown> = {};
    try {
      j = (await res.json()) as Record<string, unknown>;
    } catch {
      /* not JSON */
    }
    const msg = typeof j.message === "string" ? j.message : undefined;
    if (res.status === 200) {
      const { agentPubkey, pairingId, mcpUrl } = j;
      if (typeof agentPubkey !== "string" || typeof pairingId !== "string" || typeof mcpUrl !== "string") return fail(503, "Internal", "the agent server gave a bad answer");
      return { status: 200, body: { agentPubkey, pairingId, mcpUrl } };
    }
    if (res.status === 400 || res.status === 401) return fail(res.status, "BadRequest", msg ?? "pairing refused");
    if (res.status === 429) return fail(429, "RateLimited", msg ?? "too many agent pairings, try again later");
    // 403 (secret or peer mismatch = misconfigured box), 5xx: not the caller's fault
    return fail(503, "Internal", "agent pairing is not available right now");
  };
}
