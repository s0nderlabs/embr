// The address book: public keys and signatures only. The committed ops/addresses.devnet.json is
// the read-only seed; the live copy lives in EMBR_STATE_DIR (on the Mac the two are the same file).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { ADDRESSES_FILE, ADDRESSES_SEED_FILE } from "./env";

export interface DemoMonth {
  month: number;
  label: string;
  series: string;
  longMint: string;
  shortMint: string;
  longMarket?: string;
  shortMarket?: string;
  marketsSet?: boolean;
  settled?: boolean;
  tombstoned?: boolean;
  sigs?: Record<string, string>;
}

export interface AddressBook {
  cluster: "devnet";
  program: string;
  phoenix: string;
  keys: Record<string, string>;
  tusd?: { mint: string; metadata: string; name: string; symbol: string; decimals: number };
  config?: string;
  exec?: string;
  execUsd?: string;
  cre?: Record<string, string>;
  gpus: Record<string, { address: string; demo: boolean; daySecs: number; epochTs: number; epochDay: number; firstDay: number; graceSecs: number }>;
  demo: { gpu?: string; months: Record<string, DemoMonth> };
  tombstoned?: Record<string, { sigs: Record<string, string>; recoveredLamports?: string }>;
  sigs: Record<string, string>;
  [k: string]: unknown;
}

const EMPTY: AddressBook = {
  cluster: "devnet",
  program: "embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj",
  phoenix: "PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY",
  keys: {},
  gpus: {},
  demo: { months: {} },
  sigs: {},
};

const seedFor = (path: string): string | null => (path === ADDRESSES_FILE ? ADDRESSES_SEED_FILE : null);

/** Reads `path`; when it does not exist yet, starts from `seed` (the committed book), else empty. */
export function loadBook(path = ADDRESSES_FILE, seed = seedFor(path)): AddressBook {
  const from = existsSync(path) ? path : seed && existsSync(seed) ? seed : null;
  if (!from) return structuredClone(EMPTY);
  const b = JSON.parse(readFileSync(from, "utf8")) as AddressBook;
  b.keys ??= {};
  b.gpus ??= {};
  b.demo ??= { months: {} };
  b.demo.months ??= {};
  b.sigs ??= {};
  return b;
}

/** Re-reads, applies `f`, writes atomically (keeper and ops scripts may both update it). */
export function updateBook(f: (b: AddressBook) => void, path = ADDRESSES_FILE, seed = seedFor(path)): AddressBook {
  const b = loadBook(path, seed);
  f(b);
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(b, null, 2) + "\n");
  renameSync(tmp, path);
  return b;
}

export function recordSig(key: string, sig: string, path = ADDRESSES_FILE) {
  updateBook((b) => {
    b.sigs[key] = sig;
  }, path);
}
