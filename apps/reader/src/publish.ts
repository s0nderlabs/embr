// Publish files to the embr-files Worker (files.embr.s0nderlabs.com). Evidence is write-once on the
// Worker: the same bytes again is a no-op, different bytes are refused (409).

import { sha256Hex } from "@embr/sources";

export type PublishResult =
  | { kind: "stored" | "unchanged"; url: string; sha256: string }
  | { kind: "conflict"; url: string; sha256: string; remote: string | null; detail: string }
  | { kind: "error"; url: string; detail: string };

export interface PublishOptions {
  base: string;
  token: string;
  fetchImpl?: typeof fetch;
  retries?: number;
}

export const evidencePath = (day: string, gpu: string) => `/evidence/${day}/${gpu}.json`;

export async function putFile(path: string, bytes: Uint8Array, o: PublishOptions): Promise<PublishResult> {
  const f = o.fetchImpl ?? fetch;
  const url = o.base + path;
  const sha = sha256Hex(bytes);
  let last = "";
  for (let i = 0; i <= (o.retries ?? 2); i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, 1500 * i));
    try {
      const res = await f(url, {
        method: "PUT",
        body: bytes as Uint8Array<ArrayBuffer>,
        headers: { authorization: `Bearer ${o.token}`, "content-type": "application/json" },
      });
      const msg = (await res.text()).trim();
      if (res.status === 201) return { kind: "stored", url, sha256: sha };
      if (res.status === 200) return { kind: "unchanged", url, sha256: sha };
      if (res.status === 409) {
        // the caller must act on the bytes that are published: retry the read before giving up
        let remote: string | null = null;
        for (let j = 0; j < 3 && remote === null; j++) {
          if (j > 0) await new Promise((r) => setTimeout(r, 1000 * j));
          remote = await getFile(path, o).catch(() => null);
        }
        return { kind: "conflict", url, sha256: sha, remote, detail: msg.slice(0, 300) };
      }
      last = `http ${res.status}: ${msg.slice(0, 200)}`;
      if (res.status >= 400 && res.status < 500) break; // auth or validation: retrying will not help
    } catch (e) {
      last = String((e as Error)?.message ?? e).slice(0, 200);
    }
  }
  return { kind: "error", url, detail: last };
}

/** GET a published file's text, null when 404. */
export async function getFile(path: string, o: Pick<PublishOptions, "base" | "fetchImpl">): Promise<string | null> {
  const f = o.fetchImpl ?? fetch;
  const res = await f(o.base + path, { headers: { "cache-control": "no-cache" } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GET ${path}: http ${res.status}`);
  return await res.text();
}

/** Publish an evidence file and read it back; ok only when the served bytes hash to ours. */
export async function publishEvidence(day: string, gpu: string, text: string, o: PublishOptions): Promise<PublishResult & { verified?: boolean }> {
  const bytes = new TextEncoder().encode(text);
  const r = await putFile(evidencePath(day, gpu), bytes, o);
  if (r.kind !== "stored" && r.kind !== "unchanged") return r;
  const back = await getFile(evidencePath(day, gpu), o).catch(() => null);
  return { ...r, verified: back !== null && sha256Hex(new TextEncoder().encode(back)) === r.sha256 };
}
