// Canonical JSON: object keys sorted (by UTF-16 code unit order, which equals byte order for the
// ASCII keys used here), no whitespace, every non-ASCII character escaped as \uXXXX, integers only
// (no floats, no NaN/Infinity), no undefined. The same value always gives the same bytes, so
// sha256 of those bytes is a stable hash.

import { sha256Hex } from "./hash";

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

function str(s: string): string {
  let out = '"';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 0x22) out += '\\"';
    else if (c === 0x5c) out += "\\\\";
    else if (c === 0x08) out += "\\b";
    else if (c === 0x0c) out += "\\f";
    else if (c === 0x0a) out += "\\n";
    else if (c === 0x0d) out += "\\r";
    else if (c === 0x09) out += "\\t";
    else if (c < 0x20 || c > 0x7e) out += "\\u" + c.toString(16).padStart(4, "0");
    else out += s[i];
  }
  return out + '"';
}

export function canonical(v: unknown): string {
  if (v === null) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") {
    if (!Number.isSafeInteger(v)) throw new Error(`canonical: non-integer number ${v}`);
    return Object.is(v, -0) ? "0" : String(v);
  }
  if (typeof v === "string") return str(v);
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return "{" + keys.map((k) => str(k) + ":" + canonical(o[k])).join(",") + "}";
  }
  throw new Error(`canonical: unsupported type ${typeof v}`);
}

export function canonicalBytes(v: unknown): Uint8Array {
  return new TextEncoder().encode(canonical(v));
}

export function hashOf(v: unknown): string {
  return sha256Hex(canonicalBytes(v));
}
