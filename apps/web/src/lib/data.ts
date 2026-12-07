/*
  Data layer: one typed API client, a tiny cache keyed by string, and the live event stream.
  Screens read with useQuery(); a live event invalidates the keys it touches, so every screen
  refetches the honest way instead of patching local state.
*/
import { useEffect, useSyncExternalStore } from "react";
import { createApi, subscribe, type SseEvent } from "@embr/client";

export const API_URL: string = import.meta.env.VITE_EMBR_API_URL ?? "http://localhost:8787";
export const api = createApi({ baseUrl: API_URL });

interface Entry {
  data?: unknown;
  error?: unknown;
  loading: boolean;
  at: number;
}

const EMPTY: Entry = { loading: true, at: 0 };
const cache = new Map<string, Entry>();
const fetchers = new Map<string, () => Promise<unknown>>();
const subs = new Map<string, Set<() => void>>();
const inflight = new Map<string, Promise<void>>();
/** Keys asked to refresh while a read was already on its way: that read may be from before the change. */
const again = new Set<string>();
/** Keys dropped (nobody was listening) while a read was on its way: its answer is from before the change and must not come back. */
const discard = new Set<string>();

function emit(key: string): void {
  for (const fn of subs.get(key) ?? []) fn();
}

function run(key: string): Promise<void> {
  const running = inflight.get(key);
  if (running) {
    // The read in flight started before whatever asked for this refresh, so its answer may be
    // stale (a cancelled order still listed). Read once more when it lands; never lose the request.
    again.add(key);
    return running;
  }
  const fn = fetchers.get(key);
  if (!fn) return Promise.resolve();
  const prev = cache.get(key);
  if (!prev) cache.set(key, { loading: true, at: 0 });
  const p = fn()
    .then((data) => {
      if (!discard.has(key)) cache.set(key, { data, loading: false, at: Date.now() });
    })
    .catch((error: unknown) => {
      // Keep the last good data on screen; a failed refetch must not blank the page.
      if (!discard.has(key)) cache.set(key, { data: cache.get(key)?.data, error, loading: false, at: Date.now() });
    })
    .finally(() => {
      inflight.delete(key);
      const dropped = discard.delete(key);
      emit(key);
      // one more read when a refresh arrived meanwhile, or when someone started listening to a key
      // whose answer was thrown away; any number of refreshes during one read cost one read
      if ((again.delete(key) || dropped) && (subs.get(key)?.size ?? 0) > 0) void run(key);
    });
  inflight.set(key, p);
  return p;
}

/** Refetch every cached key that starts with one of the prefixes and is on screen. */
export function invalidate(...prefixes: string[]): void {
  for (const key of cache.keys()) {
    if (!prefixes.some((p) => key.startsWith(p))) continue;
    if ((subs.get(key)?.size ?? 0) > 0) void run(key);
    else {
      cache.delete(key);
      // a read still on its way would write the old answer straight back
      if (inflight.has(key)) discard.add(key);
    }
  }
}

export interface Query<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
}

export function useQuery<T>(key: string | null, fn: () => Promise<T>): Query<T> {
  if (key) fetchers.set(key, fn as () => Promise<unknown>);
  const entry = useSyncExternalStore(
    (notify) => {
      if (!key) return () => {};
      let set = subs.get(key);
      if (!set) subs.set(key, (set = new Set()));
      set.add(notify);
      return () => set.delete(notify);
    },
    () => (key ? (cache.get(key) ?? EMPTY) : EMPTY),
  );
  useEffect(() => {
    if (key && !cache.has(key)) void run(key);
  }, [key]);
  return { data: entry.data as T | undefined, error: entry.error, loading: entry.loading };
}

/* ---- live events -------------------------------------------------------- */

type LiveFn = (e: SseEvent) => void;
const liveSubs = new Set<LiveFn>();

/** Listen to live events (for toasts and one-off animations). Returns the unsubscribe. */
export function onLive(fn: LiveFn): () => void {
  liveSubs.add(fn);
  return () => liveSubs.delete(fn);
}

function touched(e: SseEvent): string[] {
  switch (e.type) {
    case "fix_posted":
    case "fix_carried":
      return ["index:", "series", "config", "exit:", "sale:"];
    case "fix_applied":
    case "series_listed":
    case "series_settled":
    case "markets_set":
    case "demo_rollover":
      return ["series", "positions:"];
    case "quote_updated":
      // (a request's price is worked out from the book each time it is read)
      return ["series", "book:", "quotes:", "exit:", "sale:", "approval:"];
    case "book_updated":
      // the book itself changed: an order of yours may have filled, which no event of your own reports
      return ["series", "book:", "quotes:", "exit:", "sale:", "approval:", "orders:"];
    case "resync":
      return [""];
    default:
      // Everything else belongs to a wallet: positions, rules, holdings, agent, activity.
      return ["positions:", "intents:", "holdings:", "activity:", "agent:", "approval:", "orders:", "book:", "series", "exit:", "sale:"];
  }
}

/** Open the stream for a wallet (or the public stream) and keep the cache honest. */
export function useLiveStream(wallet: string | null): void {
  useEffect(() => {
    const sub = subscribe({ baseUrl: API_URL, wallet: wallet ?? undefined }, (e) => {
      invalidate(...touched(e));
      for (const fn of liveSubs) fn(e);
    });
    return () => sub.close();
  }, [wallet]);
}
