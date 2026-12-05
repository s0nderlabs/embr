import { createHash } from "node:crypto";

/** sha256 hex of bytes (a string is hashed as its UTF-8 bytes) */
export function sha256Hex(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}
