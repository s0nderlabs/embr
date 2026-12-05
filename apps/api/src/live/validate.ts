// Request body validation shared by the live and mock APIs: a malformed POST /v1/preview gets a
// 400 that names the missing or bad field, never a raw JavaScript error.
import type { PreviewRequest } from "@embr/client/src/types";

/** Validate a preview body and name the first missing or bad field. */
export function checkPreview(b: unknown): { ok: true; req: PreviewRequest } | { ok: false; message: string } {
  if (!b || typeof b !== "object" || Array.isArray(b)) return { ok: false, message: "body must be a JSON object with a kind field" };
  const o = b as Record<string, unknown>;
  const need = (fields: string[]): string | null => {
    for (const f of fields) if (o[f] === undefined || o[f] === null || o[f] === "") return f;
    return null;
  };
  const int = (f: string) => typeof o[f] === "string" || typeof o[f] === "number" ? /^\d+$/.test(String(o[f])) : false;
  const sideOk = () => o.side === "long" || o.side === "short";
  switch (o.kind) {
    case "trade": {
      const miss = need(["series", "side", "action", "q"]);
      if (miss) return { ok: false, message: `missing field: ${miss}` };
      if (!sideOk()) return { ok: false, message: "side must be long or short" };
      if (o.action !== "buy" && o.action !== "sell") return { ok: false, message: "action must be buy or sell" };
      if (!int("q")) return { ok: false, message: "q must be a decimal integer string (base units)" };
      return { ok: true, req: o as unknown as PreviewRequest };
    }
    case "exit": {
      const miss = need(["position"]);
      if (miss) return { ok: false, message: `missing field: ${miss}` };
      return { ok: true, req: o as unknown as PreviewRequest };
    }
    case "intent": {
      const miss = need(["series", "side", "q", "maxPrice", "expiry"]);
      if (miss) return { ok: false, message: `missing field: ${miss}` };
      if (!sideOk()) return { ok: false, message: "side must be long or short" };
      if (!int("q")) return { ok: false, message: "q must be a decimal integer string (base units)" };
      if (!int("maxPrice")) return { ok: false, message: "maxPrice must be a decimal integer string (micro-dollars)" };
      if (typeof o.expiry !== "number") return { ok: false, message: "expiry must be a unix timestamp (number)" };
      return { ok: true, req: o as unknown as PreviewRequest };
    }
    case "forecast": {
      const miss = need(["id", "side", "amountUsd"]);
      if (miss) return { ok: false, message: `missing field: ${miss}` };
      return { ok: true, req: o as unknown as PreviewRequest };
    }
    case undefined:
      return { ok: false, message: "missing field: kind" };
    default:
      return { ok: false, message: "kind must be trade | exit | intent | forecast" };
  }
}
