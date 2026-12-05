// embr-files: public, read-mostly file host for embr (files.embr.s0nderlabs.com).
//
//   GET  /evidence/<YYYY-MM-DD>/<GPU>.json          daily evidence file (exact bytes, immutable)
//   GET  /evidence/demo/<series>/<day>.json          demo-clock evidence file (exact bytes, immutable)
//   GET  /method.json                                the method object (embr-method/1)
//   GET  /tokens/<file>                              token metadata JSON and images
//   PUT  any of the above with `Authorization: Bearer <PUT_TOKEN>`
//
// Evidence is write-once: a PUT of the same bytes is a no-op (200), a PUT of different bytes is
// refused (409), so a published evidence_hash can never stop matching its file. The handler is a
// pure function of (request, env) so it runs unchanged in bun tests against an in-memory store.

export interface KvLike {
  getWithMetadata<M>(key: string, type: "arrayBuffer"): Promise<{ value: ArrayBuffer | null; metadata: M | null }>;
  put(key: string, value: ArrayBuffer | Uint8Array, opts?: { metadata?: unknown }): Promise<void>;
}

export interface Env {
  FILES: KvLike;
  PUT_TOKEN: string;
}

export interface FileMeta {
  ct: string;
  sha256: string;
  bytes: number;
  put_at: number;
}

const GPUS = new Set(["H100", "H200", "B200"]);
const MAX_BYTES = 4 * 1024 * 1024;

type Route =
  | { kind: "evidence"; key: string; day: string; gpu: string }
  | { kind: "demo"; key: string }
  | { kind: "method"; key: string }
  | { kind: "token"; key: string; ct: string };

const TOKEN_TYPES: Record<string, string> = {
  json: "application/json",
  png: "image/png",
  svg: "image/svg+xml",
  webp: "image/webp",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
};

function validDay(d: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const t = Date.parse(`${d}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d;
}

/** Map a URL path to a storage key, or null when the path is not served. */
export function route(path: string): Route | null {
  let m = /^\/evidence\/(\d{4}-\d{2}-\d{2})\/([A-Z0-9]{2,8})\.json$/.exec(path);
  if (m) {
    const [, day, gpu] = m;
    if (!validDay(day!) || !GPUS.has(gpu!)) return null;
    return { kind: "evidence", key: `evidence/${day}/${gpu}.json`, day: day!, gpu: gpu! };
  }
  m = /^\/evidence\/demo\/([A-Za-z0-9_-]{1,64})\/(\d{1,10})\.json$/.exec(path);
  if (m) return { kind: "demo", key: `evidence/demo/${m[1]}/${m[2]}.json` };
  if (path === "/method.json") return { kind: "method", key: "method.json" };
  m = /^\/tokens\/([A-Za-z0-9][A-Za-z0-9._-]{0,95})\.([a-z]{3,4})$/.exec(path);
  if (m) {
    const ct = TOKEN_TYPES[m[2]!];
    if (!ct || m[1]!.includes("..")) return null;
    return { kind: "token", key: `tokens/${m[1]}.${m[2]}`, ct };
  }
  return null;
}

async function sha256Hex(b: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", b);
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** constant-time string compare (length leak only) */
function sameToken(a: string, b: string): boolean {
  if (a.length !== b.length || b.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function bytesEqual(a: ArrayBuffer, b: ArrayBuffer): boolean {
  if (a.byteLength !== b.byteLength) return false;
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, HEAD, OPTIONS",
  "access-control-expose-headers": "x-embr-sha256, content-length",
};

function text(status: number, msg: string, extra: Record<string, string> = {}): Response {
  return new Response(msg + "\n", { status, headers: { "content-type": "text/plain; charset=utf-8", ...CORS, ...extra } });
}

function cacheFor(r: Route): string {
  return r.kind === "evidence" || r.kind === "demo" ? "public, max-age=31536000, immutable" : "public, max-age=300";
}

function ctFor(r: Route): string {
  return r.kind === "token" ? r.ct : "application/json";
}

/** Checks a body before it is stored: JSON files must parse; evidence must name its own day and GPU. */
function checkBody(r: Route, body: ArrayBuffer): string | null {
  if (body.byteLength === 0) return "empty body";
  if (body.byteLength > MAX_BYTES) return "body too large";
  if (ctFor(r) !== "application/json") return null;
  let obj: unknown;
  try {
    obj = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  } catch {
    return "body is not valid UTF-8 JSON";
  }
  if (r.kind === "evidence") {
    const o = obj as { format?: unknown; day?: unknown; gpu?: unknown };
    if (o === null || typeof o !== "object") return "evidence must be an object";
    if (o.format !== "embr-evidence/1") return "evidence format must be embr-evidence/1";
    if (o.day !== r.day || o.gpu !== r.gpu) return `evidence names ${String(o.gpu)} ${String(o.day)}, path is ${r.gpu} ${r.day}`;
  }
  return null;
}

export async function handle(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (url.pathname === "/" || url.pathname === "/health") return text(200, "embr-files ok");
  const r = route(url.pathname);
  if (!r) return text(404, "not found");

  if (req.method === "GET" || req.method === "HEAD") {
    const { value, metadata } = await env.FILES.getWithMetadata<FileMeta>(r.key, "arrayBuffer");
    if (value === null) return text(404, "not found", { "cache-control": "public, max-age=30" });
    const headers: Record<string, string> = {
      "content-type": metadata?.ct ?? ctFor(r),
      "cache-control": cacheFor(r),
      "content-length": String(value.byteLength),
      "x-content-type-options": "nosniff",
      ...CORS,
    };
    if (metadata?.sha256) {
      headers["x-embr-sha256"] = metadata.sha256;
      headers.etag = `"${metadata.sha256}"`;
      if (req.headers.get("if-none-match") === headers.etag) return new Response(null, { status: 304, headers });
    }
    return new Response(req.method === "HEAD" ? null : value, { status: 200, headers });
  }

  if (req.method === "PUT") {
    const auth = req.headers.get("authorization") ?? "";
    const tok = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!env.PUT_TOKEN || !sameToken(tok, env.PUT_TOKEN)) return text(401, "unauthorized");
    const body = await req.arrayBuffer();
    const bad = checkBody(r, body);
    if (bad) return text(400, bad);
    const sha = await sha256Hex(body);
    const immutable = r.kind === "evidence" || r.kind === "demo";
    if (immutable) {
      const cur = await env.FILES.getWithMetadata<FileMeta>(r.key, "arrayBuffer");
      if (cur.value !== null) {
        if (bytesEqual(cur.value, body)) return text(200, `unchanged ${sha}`, { "x-embr-sha256": sha });
        return text(409, `refused: ${r.key} already holds different bytes (sha256 ${cur.metadata?.sha256 ?? "?"})`);
      }
    }
    const meta: FileMeta = { ct: ctFor(r), sha256: sha, bytes: body.byteLength, put_at: Math.floor(Date.now() / 1000) };
    await env.FILES.put(r.key, body, { metadata: meta });
    return text(201, `stored ${sha}`, { "x-embr-sha256": sha });
  }

  return text(405, "method not allowed", { allow: "GET, HEAD, PUT, OPTIONS" });
}
