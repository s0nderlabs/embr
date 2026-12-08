// Request body validation shared by the live and mock APIs: a malformed POST /v1/preview gets a
// 400 that names the missing or bad field, never a raw JavaScript error.
import type { Micro, PreviewRequest } from "@embr/client/src/types";
import { isAddress } from "./faucet";

/** A trade preview may carry a price limit: maxPrice (buys) or minPrice (sells), micro-dollars. */
export type CheckedPreview = Exclude<PreviewRequest, { kind: "trade" }> | (Extract<PreviewRequest, { kind: "trade" }> & { maxPrice?: Micro; minPrice?: Micro });

/** Validate a preview body and name the first missing or bad field. */
export function checkPreview(b: unknown): { ok: true; req: CheckedPreview } | { ok: false; message: string } {
  if (!b || typeof b !== "object" || Array.isArray(b)) return { ok: false, message: "body must be a JSON object with a kind field" };
  const o = b as Record<string, unknown>;
  const need = (fields: string[]): string | null => {
    for (const f of fields) if (o[f] === undefined || o[f] === null || o[f] === "") return f;
    return null;
  };
  const int = (f: string) => typeof o[f] === "string" || typeof o[f] === "number" ? /^\d+$/.test(String(o[f])) : false;
  const sideOk = () => o.side === "long" || o.side === "short";
  // optional signer: a 32-byte base58 address or absent
  const ownerBad = () => o.owner !== undefined && o.owner !== null && o.owner !== "" && !isAddress(o.owner);
  switch (o.kind) {
    case "trade": {
      const miss = need(["series", "side", "action", "q"]);
      if (miss) return { ok: false, message: `missing field: ${miss}` };
      if (!sideOk()) return { ok: false, message: "side must be long or short" };
      if (o.action !== "buy" && o.action !== "sell") return { ok: false, message: "action must be buy or sell" };
      if (ownerBad()) return { ok: false, message: "owner must be a base58 address" };
      if (!int("q")) return { ok: false, message: "q must be a decimal integer string (base units)" };
      const given = (f: string) => o[f] !== undefined && o[f] !== null && o[f] !== "";
      const limitField = o.action === "buy" ? "maxPrice" : "minPrice";
      const otherField = o.action === "buy" ? "minPrice" : "maxPrice";
      if (given(otherField)) return { ok: false, message: `${otherField} applies to ${o.action === "buy" ? "sells" : "buys"}; a ${o.action} takes ${limitField}` };
      if (given(limitField)) {
        if (!int(limitField)) return { ok: false, message: `${limitField} must be a decimal integer string (micro-dollars)` };
        o[limitField] = String(o[limitField]);
      } else {
        delete o[limitField];
      }
      return { ok: true, req: o as unknown as CheckedPreview };
    }
    case "exit": {
      const miss = need(["position"]);
      if (miss) return { ok: false, message: `missing field: ${miss}` };
      return { ok: true, req: o as unknown as CheckedPreview };
    }
    case "intent": {
      const miss = need(["series", "side", "q", "maxPrice", "expiry"]);
      if (miss) return { ok: false, message: `missing field: ${miss}` };
      if (!sideOk()) return { ok: false, message: "side must be long or short" };
      if (!int("q")) return { ok: false, message: "q must be a decimal integer string (base units)" };
      if (!int("maxPrice")) return { ok: false, message: "maxPrice must be a decimal integer string (micro-dollars)" };
      if (typeof o.expiry !== "number") return { ok: false, message: "expiry must be a unix timestamp (number)" };
      if (ownerBad()) return { ok: false, message: "owner must be a base58 address" };
      return { ok: true, req: o as unknown as CheckedPreview };
    }
    case "forecast": {
      const miss = need(["id", "side", "amountUsd"]);
      if (miss) return { ok: false, message: `missing field: ${miss}` };
      return { ok: true, req: o as unknown as CheckedPreview };
    }
    case undefined:
      return { ok: false, message: "missing field: kind" };
    default:
      return { ok: false, message: "kind must be trade | exit | intent | forecast" };
  }
}
