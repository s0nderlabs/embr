// HTTP front of the agent server (Bun.serve fetch handler):
//   POST|GET|DELETE /mcp/<token>     MCP Streamable HTTP (stateless: one server + transport per request)
//   ...             /mcp?token=<t>   same, token as a query parameter (or Authorization: Bearer <t>)
//   POST /internal/pair {owner, ts, signature}
//                                    new pairing -> {agentPubkey, pairingId, mcpUrl}; for the API to proxy.
//                                    Fails closed: the server refuses to start without
//                                    EMBR_AGENT_PAIR_SECRET; a call needs that secret (x-embr-pair-secret,
//                                    constant-time compare) AND a loopback TCP peer (the real socket
//                                    address, never X-Forwarded-For) AND the owner's signature over
//                                    agentPairMessage(owner, ts) (src/proof.ts).
//   GET  /health                     {ok, pairings, gas}
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createHash, timingSafeEqual } from "node:crypto";
import { createAgentMcpServer } from "./mcp";
import { PairError, type Pairing, type PairingStore } from "./pairings";
import { checkPairProof, parsePairProof, SeenSignatures } from "./proof";
import type { ToolContext } from "./tools";

export interface HttpDeps {
  store: PairingStore;
  /** Tool context of a pairing. */
  contextFor: (p: Pairing) => ToolContext;
  /** Required (createHandler throws without it): the API sends it as x-embr-pair-secret. */
  pairSecret: string;
  gasAddress?: string;
  log?: (line: string) => void;
  /** Unix seconds (tests). */
  now?: () => number;
}

/** Shortest accepted EMBR_AGENT_PAIR_SECRET. */
export const MIN_PAIR_SECRET_LEN = 16;

/** The TCP peer address of a request (Bun: server.requestIP(req)?.address). */
export type PeerIp = (req: Request) => string | null;

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
export const isLoopback = (ip: string | null): boolean => !!ip && LOOPBACK.has(ip);

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

/** Constant-time secret check: both sides hashed first, so neither the content nor the length leaks. */
export function secretOk(given: string | null, want: string): boolean {
  if (!given || !want) return false;
  const h = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(h(given), h(want));
}

/** The connector token of a request: /mcp/<token>, ?token=, or Authorization: Bearer. */
export function tokenOf(req: Request, url: URL): string | null {
  const m = url.pathname.match(/^\/mcp\/([A-Za-z0-9_-]{20,128})\/?$/);
  if (m) return m[1]!;
  if (url.pathname === "/mcp" || url.pathname === "/mcp/") {
    const q = url.searchParams.get("token");
    if (q) return q;
    const auth = req.headers.get("authorization");
    const b = auth?.match(/^Bearer\s+(\S+)$/i);
    if (b) return b[1]!;
  }
  return null;
}

export function createHandler(d: HttpDeps) {
  // Fail closed at startup: no pair secret (or a weak one) = the server does not start.
  if (!d.pairSecret || d.pairSecret.length < MIN_PAIR_SECRET_LEN) {
    throw new Error(`EMBR_AGENT_PAIR_SECRET is required (at least ${MIN_PAIR_SECRET_LEN} characters, e.g. openssl rand -hex 32)`);
  }
  const log = d.log ?? (() => {});
  const now = d.now ?? (() => Math.floor(Date.now() / 1000));
  const seen = new SeenSignatures();
  return async function handle(req: Request, peerIp: PeerIp = () => null): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;

    if (path === "/health" && req.method === "GET") {
      return json(200, { ok: true, service: "embr-agent", pairings: d.store.size(), gas: d.gasAddress ?? null, now: Math.floor(Date.now() / 1000) });
    }

    if (path === "/internal/pair") {
      if (req.method !== "POST") return json(405, { error: "BadRequest", message: "POST only" });
      // Fail closed: the caller must be a loopback socket (the API on the same box) and present the
      // shared secret. Headers like X-Forwarded-For are never trusted for this.
      if (!isLoopback(peerIp(req))) return json(403, { error: "BadRequest", message: "pairing is internal" });
      if (!secretOk(req.headers.get("x-embr-pair-secret"), d.pairSecret)) return json(403, { error: "BadRequest", message: "bad pair secret" });
      let body: unknown;
      try {
        body = await req.json();
      } catch {
        return json(400, { error: "BadRequest", message: "body must be JSON {owner, ts, signature}" });
      }
      const proof = parsePairProof(body);
      if (!proof) return json(400, { error: "BadRequest", message: "body must be {owner: base58 address, ts: unix seconds, signature: base58}" });
      const t = now();
      const why = await checkPairProof(proof, t);
      if (why) return json(401, { error: "BadRequest", message: why });
      if (!seen.claim(proof.signature, proof.ts, t)) return json(401, { error: "BadRequest", message: "this pairing signature was already used; sign a fresh one" });
      try {
        const r = await d.store.pair(proof.owner);
        log(`pair owner=${r.owner} agent=${r.agentPubkey} id=${r.pairingId}`);
        return json(200, { agentPubkey: r.agentPubkey, pairingId: r.pairingId, mcpUrl: r.mcpUrl });
      } catch (e) {
        if (e instanceof PairError) return json(e.code === "RateLimited" ? 429 : e.code === "BadRequest" ? 400 : 500, { error: e.code, message: e.message });
        log(`pair error ${e instanceof Error ? e.message : String(e)}`);
        return json(500, { error: "Internal", message: "pairing failed" });
      }
    }

    if (path === "/mcp" || path.startsWith("/mcp/")) {
      const token = tokenOf(req, url);
      const pairing = token ? d.store.resolve(token) : null;
      if (!pairing) {
        return json(401, { jsonrpc: "2.0", error: { code: -32001, message: "unknown or missing embr connector token: pair an agent at https://embr.s0nderlabs.com/agent" }, id: null });
      }
      const server = createAgentMcpServer(d.contextFor(pairing));
      const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      await server.connect(transport);
      try {
        return await transport.handleRequest(req);
      } finally {
        // stateless: the response body is fully built (JSON mode), so closing now is safe
        void transport.close().catch(() => {});
        void server.close().catch(() => {});
      }
    }

    return json(404, { error: "NotFound" });
  };
}
