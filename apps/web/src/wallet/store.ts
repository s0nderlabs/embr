/*
  The wallet, as the app sees it: one hook, `useWallet()`, the same in the lab and live.

  Mock (lab): the address is the stage's fixture wallet; "connecting" any way just sets it, and
  the lab's logged in / out switch keeps working because it writes the same stage field.
  Live: LiveWallet.tsx (loaded only in a live build) does the real connecting and pushes its
  state here. Nothing in this file imports Privy, so the lab never loads it.
*/
import { useSyncExternalStore } from "react";
import type { TransactionSigner } from "@solana/kit";
import { setStage, useStage, walletOf } from "../lib/stage";
import { MOCK } from "./mode";

/** The ways in, as apps/smoke has them (his set: Phantom, Solflare, Privy email). */
export type WayKey = "Phantom" | "Solflare" | "Email";

export interface Way {
  key: WayKey;
  label: string;
  /** One short line under the name: "Detected", "Opens the app", "Not installed", "Code by email". */
  note: string;
  /** False when pressing it cannot work here (desktop with no extension). */
  ready: boolean;
}

/**
 * loading: the live wallet layer is still starting.
 * out: nobody is logged in. connecting: a wallet or the email login is open.
 * in: an address is ready to sign.
 */
export type WalletStatus = "loading" | "out" | "connecting" | "in";

export interface WalletState {
  mode: "mock" | "live";
  status: WalletStatus;
  address: string | null;
  /** What to call this login where it is shown: "Google" for a Google login (its kind is "Email", the Privy way). */
  how: string | null;
  /** Which way this login came through ("Lab" for the fixture). */
  kind: WayKey | "Lab" | null;
  /** The last thing that went wrong, in plain words, or null. */
  error: string | null;
  ways: Way[];
  /** Signs transactions (live only; null in the lab and when logged out). */
  signer: TransactionSigner | null;
  /** Signs plain bytes, for proofs such as pairing an agent (live only). */
  signMessage: ((message: Uint8Array) => Promise<Uint8Array>) | null;
}

export interface WalletApi extends WalletState {
  connect: (way: WayKey) => Promise<void>;
  disconnect: () => Promise<void>;
  clearError: () => void;
  /** The connect sheet: open it from any "Log in" button. */
  sheetOpen: boolean;
  openSheet: () => void;
  closeSheet: () => void;
}

/* ---- the small external store --------------------------------------------- */

interface Handlers {
  connect: (way: WayKey) => Promise<void>;
  disconnect: () => Promise<void>;
  /** Drop the error where it is kept (the bridge's own state), or it is published again on its next render. */
  clearError: () => void;
}

const LIVE_START: WalletState = { mode: "live", status: "loading", address: null, kind: null, how: null, error: null, ways: [], signer: null, signMessage: null };

let live: WalletState = LIVE_START;
let handlers: Handlers | null = null;
let sheetOpen = false;
const subs = new Set<() => void>();
let snapshot: { live: WalletState; sheetOpen: boolean } = { live, sheetOpen };

function emit(): void {
  snapshot = { live, sheetOpen };
  for (const fn of subs) fn();
}

/** LiveWallet only: publish what the real wallet layer knows. */
export function publishLive(patch: Partial<WalletState>, h?: Handlers): void {
  if (h) handlers = h;
  const next: WalletState = { ...live, ...patch, mode: "live" };
  // Only a real change is news. LiveWallet now publishes only when one of its values changes, but
  // this check stays as the backstop: telling the app again when nothing changed re-renders whoever
  // listens, which once looped forever and left the live build a blank page (Dec 7, first real load).
  // A field added to WalletState must be added here too, or its updates are dropped.
  const same =
    next.status === live.status &&
    next.address === live.address &&
    next.kind === live.kind &&
    next.how === live.how &&
    next.error === live.error &&
    next.signer === live.signer &&
    next.signMessage === live.signMessage &&
    next.ways.length === live.ways.length &&
    next.ways.every((w, i) => {
      const o = live.ways[i];
      return o !== undefined && o.key === w.key && o.label === w.label && o.note === w.note && o.ready === w.ready;
    });
  if (same) return;
  live = next;
  emit();
}

export function openWalletSheet(): void {
  sheetOpen = true;
  emit();
}
export function closeWalletSheet(): void {
  sheetOpen = false;
  emit();
}

/** The live wallet outside React (act.ts): its address and both ways it signs, or null when logged out. */
export function liveSigner(): { address: string; signer: TransactionSigner; signMessage: (message: Uint8Array) => Promise<Uint8Array> } | null {
  return live.address && live.signer && live.signMessage ? { address: live.address, signer: live.signer, signMessage: live.signMessage } : null;
}

const MOCK_WAYS: Way[] = [
  { key: "Phantom", label: "Phantom", note: "Lab wallet", ready: true },
  { key: "Solflare", label: "Solflare", note: "Lab wallet", ready: true },
  { key: "Email", label: "Google or email", note: "Lab wallet", ready: true },
];

function useSnap() {
  return useSyncExternalStore(
    (fn) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    () => snapshot,
  );
}

export function useWallet(): WalletApi {
  const stage = useStage();
  const snap = useSnap();
  const common = {
    sheetOpen: snap.sheetOpen,
    openSheet: openWalletSheet,
    closeSheet: closeWalletSheet,
  };
  if (MOCK) {
    const address = walletOf(stage);
    return {
      mode: "mock",
      status: address ? "in" : "out",
      address,
      kind: address ? "Lab" : null,
      how: address ? "Lab wallet" : null,
      // the lab's wallet cannot fail to connect
      error: null,
      ways: MOCK_WAYS,
      signer: null,
      signMessage: null,
      connect: async () => setStage({ wallet: "fixture" }),
      disconnect: async () => setStage({ wallet: "none" }),
      clearError: () => {},
      ...common,
    };
  }
  return {
    ...snap.live,
    connect: async (way) => {
      if (!handlers) return;
      await handlers.connect(way);
    },
    disconnect: async () => {
      if (!handlers) return;
      await handlers.disconnect();
    },
    clearError: () => handlers?.clearError(),
    ...common,
  };
}

/** Just the address (or null): what App passes down as `wallet`. */
export function useWalletAddress(): string | null {
  return useWallet().address;
}
