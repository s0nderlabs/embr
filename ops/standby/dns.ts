#!/usr/bin/env bun
// Point an embr hostname at the box or at the Mac's standby tunnel (Cloudflare DNS API). The API
// token is read from the Keychain (embr.cloudflare-dns-token, account api-token) and never printed.
//
//   bun ops/standby/dns.ts show [host]                       records for host (default api.embr.s0nderlabs.com)
//   bun ops/standby/dns.ts to-tunnel [host]                  CNAME (proxied) -> <tunnel id>.cfargotunnel.com
//   bun ops/standby/dns.ts to-box [host]                     A 13.229.2.221 (DNS only, TTL 60)
//   bun ops/standby/dns.ts delete <host>                     remove every A/AAAA/CNAME record of host
//
// The tunnel is the named Cloudflare tunnel "embr-standby" (created once with `cloudflared tunnel
// create embr-standby`; its credentials live in ~/.cloudflared/<id>.json). TLS for a proxied
// *.embr.s0nderlabs.com name is served by Cloudflare's edge certificate (SAN *.embr.s0nderlabs.com).

const ZONE_NAME = "s0nderlabs.com";
const BOX_IP = process.env.EMBR_BOX_IP ?? "13.229.2.221";
const TUNNEL_ID = process.env.EMBR_TUNNEL_ID ?? "da6213f8-f253-487d-affb-58967e55aaac";

function token(): string {
  const env = process.env.EMBR_CLOUDFLARE_DNS_TOKEN;
  if (env) return env;
  const r = Bun.spawnSync(["security", "find-generic-password", "-s", "embr.cloudflare-dns-token", "-a", "api-token", "-w"], { stderr: "ignore" });
  const t = r.stdout.toString().trim();
  if (r.exitCode !== 0 || !t) throw new Error("no Cloudflare DNS token (Keychain embr.cloudflare-dns-token)");
  return t;
}

interface Rec {
  id: string;
  type: string;
  name: string;
  content: string;
  proxied: boolean;
  ttl: number;
}

async function cf<T>(path: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token()}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  const j = (await r.json()) as { success: boolean; result: T; errors: { message: string }[] };
  if (!j.success) throw new Error(`cloudflare ${path.split("?")[0]}: ${j.errors.map((e) => e.message).join("; ")}`);
  return j.result;
}

async function zoneId(): Promise<string> {
  const z = await cf<{ id: string }[]>(`/zones?name=${ZONE_NAME}`);
  if (!z[0]) throw new Error(`zone ${ZONE_NAME} not visible to this token`);
  return z[0].id;
}

async function records(z: string, host: string): Promise<Rec[]> {
  const all = await cf<Rec[]>(`/zones/${z}/dns_records?name=${encodeURIComponent(host)}&per_page=50`);
  return all.filter((r) => ["A", "AAAA", "CNAME"].includes(r.type));
}

const fmt = (r: Rec) => `${r.type} ${r.name} -> ${r.content} (${r.proxied ? "proxied" : "dns only"}, ttl ${r.ttl})`;

async function replace(z: string, host: string, rec: Omit<Rec, "id" | "name">) {
  for (const r of await records(z, host)) {
    await cf(`/zones/${z}/dns_records/${r.id}`, { method: "DELETE" });
    console.log(`deleted ${fmt(r)}`);
  }
  const made = await cf<Rec>(`/zones/${z}/dns_records`, { method: "POST", body: JSON.stringify({ ...rec, name: host }) });
  console.log(`created ${fmt(made)}`);
}

const [cmd = "show", hostArg] = process.argv.slice(2);
const host = hostArg ?? "api.embr.s0nderlabs.com";
if (!host.endsWith(`.${ZONE_NAME}`)) throw new Error(`host must be under ${ZONE_NAME}`);
const z = await zoneId();
switch (cmd) {
  case "show":
    for (const r of await records(z, host)) console.log(fmt(r));
    break;
  case "to-tunnel":
    await replace(z, host, { type: "CNAME", content: `${TUNNEL_ID}.cfargotunnel.com`, proxied: true, ttl: 1 });
    break;
  case "to-box":
    await replace(z, host, { type: "A", content: BOX_IP, proxied: false, ttl: 60 });
    break;
  case "delete":
    if (!hostArg) throw new Error("delete needs an explicit host");
    if (host === "api.embr.s0nderlabs.com") throw new Error("refusing to delete the live api record; use to-box / to-tunnel");
    for (const r of await records(z, host)) {
      await cf(`/zones/${z}/dns_records/${r.id}`, { method: "DELETE" });
      console.log(`deleted ${fmt(r)}`);
    }
    break;
  default:
    throw new Error(`unknown command ${cmd}`);
}
