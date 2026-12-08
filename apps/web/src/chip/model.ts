/*
  What a Chip page knows, independent of how a direction draws it.
  No payout math here: every money figure comes from the API or its preview.
*/
import { useEffect, useMemo, useRef, useState } from "react";
import {
  type BookResponse,
  type ConfigResponse,
  type GpuId,
  type HistoryPoint,
  type IndexHistory,
  type IndexToday,
  type IntentPreview,
  type SeriesItem,
  type Side,
  type TradePreview,
  usd,
  incomeRate,
} from "@embr/client";
import { api, useQuery } from "../lib/data";
import { useWalletAddress } from "../wallet/store";

export const RANGES = [
  { key: "1W", days: 7, words: "past week", ago: "a week ago" },
  { key: "2W", days: 14, words: "past two weeks", ago: "two weeks ago" },
  { key: "1M", days: 31, words: "past month", ago: "a month ago" },
] as const;
export type RangeKey = (typeof RANGES)[number]["key"];

export interface ChipData {
  config: ConfigResponse | undefined;
  today: IndexToday | undefined;
  points: HistoryPoint[];
  series: SeriesItem[];
  ready: boolean;
}

export function useChipData(gpu: GpuId): ChipData {
  const config = useQuery("config", () => api.config());
  const today = useQuery<IndexToday>(`index:today:${gpu}`, () => api.indexToday(gpu));
  const history = useQuery<IndexHistory>(`index:history:${gpu}`, () => api.indexHistory(gpu));
  const series = useQuery<SeriesItem[]>(`series:${gpu}`, () => api.series({ gpu }));
  return {
    config: config.data,
    today: today.data,
    points: history.data?.points ?? [],
    series: series.data ?? [],
    ready: Boolean(today.data && history.data && series.data),
  };
}

/** Micro-dollar string to a plain number, for drawing only (never for money shown as text). */
export function toNum(micro: string | null | undefined): number {
  return micro ? Number(micro) / 1_000_000 : 0;
}

export interface Move {
  /** today minus the first point of the range, in micro-dollars (signed bigint as string) */
  delta: string;
  dir: "up" | "down" | "flat";
  words: string;
}

/** Today against the price `days` days back (so "a week ago" really is seven days). */
export function moveOver(points: HistoryPoint[], days: number, words: string, ago: string): Move | null {
  if (points.length < 2) return null;
  const slice = points.slice(-Math.min(days + 1, points.length));
  const first = slice[0];
  const last = slice[slice.length - 1];
  if (!first || !last) return null;
  const d = BigInt(last.value) - BigInt(first.value);
  const dir = d > 0n ? "up" : d < 0n ? "down" : "flat";
  const abs = d < 0n ? -d : d;
  const amount = usd(abs.toString());
  const text = dir === "flat" ? `Unchanged over the ${words}` : `${amount} ${dir === "up" ? "higher" : "lower"} than ${ago}`;
  return { delta: d.toString(), dir, words: text };
}

/* ---- the lock sentence --------------------------------------------------- */

export const HOUR_STEPS = [10, 25, 50, 100, 200, 400, 730] as const;
export const HOURS_MIN = 1;
export const HOURS_MAX = 1000;

/**
 * The four things a person can say.
 * cost: a renter locks what they pay. income: an owner locks what their GPUs earn.
 * view: someone with an opinion takes a side. if: a cost lock that waits for a price.
 */
export type Kind = "cost" | "income" | "view" | "if";
export type Lean = "pricier" | "cheaper";
/**
 * Who is speaking. Each label says what the person wants (his words, Dec 6: "I have a view" and
 * "If prices jump" did not say who they are for: "why don't we make it like i want to trade").
 */
export const KINDS: { key: Kind; tab: string; who: string }[] = [
  { key: "cost", tab: "I rent GPUs", who: "Lock what you pay" },
  { key: "income", tab: "I own GPUs", who: "Lock what you earn" },
  { key: "view", tab: "I want to trade", who: "Take a side on where the price goes" },
  { key: "if", tab: "I want a rule", who: "Lock what you pay only if the price jumps" },
];

export interface Lock {
  kind: Kind;
  setKind: (k: Kind) => void;
  /** view only: which way you think the price goes */
  lean: Lean;
  setLean: (l: Lean) => void;
  /** which token this sentence buys */
  side: Side;
  /** paid out every day (locks) or held and sold when you like (a view) */
  daily: boolean;
  series: SeriesItem | undefined;
  months: SeriesItem[];
  setSeries: (address: string) => void;
  hours: number;
  setHours: (h: number) => void;
  /** hours as base units, the exact amount previewed and signed */
  q: string;
  /** if only: the price that sets it off, micro-dollars */
  trigger: string;
  setTrigger: (micro: string) => void;
  preview: TradePreview | undefined;
  /** if only: what is set aside now and what comes back */
  waiting: IntentPreview | undefined;
  /** Pro only: the most you will pay per hour (micro-dollars), or null for "what is on offer" */
  cap: string | null;
  setCap: (micro: string | null) => void;
  /** a ceiling is set and these hours cannot all be had at or under it right now */
  capBlocks: boolean;
  /** a price of your own is set and these hours cannot be had at it right now */
  tooLow: boolean;
  /**
   * The ceiling is too low to fill now, but this market takes orders that wait (an open book): the
   * order can rest in the book at that price instead of being refused. Never true on older markets.
   */
  rests: boolean;
  /** true while a newer preview is on its way (figures on screen are one step behind) */
  settling: boolean;
  book: BookResponse | undefined;
  /** the rate per hour the sentence states (see rateOf: on the down side this is the cap minus the token's price) */
  price: string | undefined;
  /** true when everything needed to sign is on screen and fillable */
  ready: boolean;
}

const STEP = 50_000n; // five cents, the step the trigger price moves in

/** What a waiting buy order sets aside: its price for every hour (`q` in base units, one token is one GPU-hour). */
export function setAside(price: string, q: string): string {
  return ((BigInt(price) * BigInt(q)) / 1_000_000n).toString();
}

/**
 * The rate a sentence states, from the price of the token it buys.
 *
 * The up side (Long) pays the month's average, so its token price IS the rate. The down side
 * (Short) pays the cap MINUS the average, so what an owner really locks, and the level a "cheaper"
 * view has to end under, is the cap minus the Short's price. Showing the Short's own price as "the
 * income" told an owner they locked more than the market rate (found Dec 6, confirmed on devnet
 * Dec 7: Short at $4.63 under a cap of $8.85 is an income of $4.22, not $4.63).
 * Money lines (what you pay, the most you can lose) are token amounts and never go through this.
 */
export function rateOf(side: Side, tokenPrice: string | undefined, series: Pick<SeriesItem, "cap"> | undefined): string | undefined {
  if (!tokenPrice || side === "long") return tokenPrice;
  if (!series) return undefined;
  return incomeRate(series.cap, tokenPrice).toString();
}

/*
 * A lock at a price of your own that cannot be had yet, said in the sentence (his ask, Dec 7: press
 * a price, the price changes, the sentence stays a lock). It waits, and when sellers offer all the
 * hours at that price or better it becomes the lock itself, paid out daily: on chain that is a
 * rule that is always ready (the client's OWN_PRICE_TRIGGER), with your price as the most it may
 * pay. Pro's ticket is the order book's own tool, so there the same price is an order that rests
 * in the book instead.
 */
/**
 * What a price of your own means right now, worked out once for every place that says it (the
 * line under the sentence, the picker's foot, the Review button, the sign sheet):
 * - "hold": a lock that waits for the price and then locks (the sentence);
 * - "rests": an order that rests in the order book (a view, and everything in Pro);
 * - "low": the price cannot be had and this market takes no order that waits; `need` is the rate these hours need.
 * `aside` is what waiting sets aside. null: no price of your own, or it can be had right now.
 */
export type OwnPrice = { is: "hold" | "rests"; aside: string } | { is: "low"; need: string } | null;
export function ownPrice(lock: Lock, pro: boolean): OwnPrice {
  if (lock.cap === null || lock.kind === "if") return null;
  if (!pro && lock.tooLow && (lock.kind === "cost" || lock.kind === "income")) return { is: "hold", aside: setAside(lock.cap, lock.q) };
  if (lock.rests) return { is: "rests", aside: setAside(lock.cap, lock.q) };
  if (lock.capBlocks && lock.preview?.ok) return { is: "low", need: rateOf(lock.side, lock.preview.worstPrice, lock.series) ?? "0" };
  return null;
}
/**
 * Your price already meets the best seller. An order at it does not only wait: it buys what is on
 * offer at that price at once, and only the rest rests in the book (seen live on devnet, Dec 7).
 */
export function meetsBest(lock: Pick<Lock, "book" | "cap">): boolean {
  const best = lock.book?.asks[0]?.price;
  return Boolean(best && lock.cap && BigInt(best) <= BigInt(lock.cap));
}
/** Whether Review may open and the sheet may sign: never on figures that are a step behind. */
export function canReview(lock: Lock, pro: boolean): boolean {
  const own = ownPrice(lock, pro);
  return lock.ready || (!lock.settling && own !== null && own.is !== "low");
}


export function useLock(gpu: GpuId, all: SeriesItem[], today: string | undefined): Lock {
  // Only months that can still be locked, the running one first. The demo chip keeps every month it
  // has ever finished in its list: without this the sentence opened on a month that was long over
  // (price $0.00, nothing on offer).
  const series = useMemo(() => {
    const open = all.filter((s) => s.status !== "final");
    return [...open.filter((s) => s.status === "active"), ...open.filter((s) => s.status !== "active")];
  }, [all]);
  const [kind, setKind] = useState<Kind>("cost");
  const [lean, setLean] = useState<Lean>("pricier");
  const [address, setAddress] = useState<string | null>(null);
  const [hours, setHoursRaw] = useState<number>(100);
  const [triggerRaw, setTrigger] = useState<string | null>(null);
  const [cap, setCap] = useState<string | null>(null);
  const [preview, setPreview] = useState<TradePreview | undefined>(undefined);
  const [waiting, setWaiting] = useState<IntentPreview | undefined>(undefined);
  const [settling, setSettling] = useState(false);
  const ticket = useRef(0);

  const chosen = useMemo(
    () => series.find((s) => s.address === address) ?? series[0],
    [series, address],
  );
  const side: Side = kind === "income" || (kind === "view" && lean === "cheaper") ? "short" : "long";
  const daily = kind !== "view";

  // A different chip has different months and a different price: forget the old picks.
  useEffect(() => {
    setAddress(null);
    setTrigger(null);
  }, [gpu]);
  // A ceiling was set against one book: another month, side or chip has other prices.
  useEffect(() => setCap(null), [gpu, address, kind, lean]);


  // The trigger starts a little above today's price, on a five-cent step. Drawing a default only.
  const trigger = useMemo(() => {
    if (triggerRaw) return triggerRaw;
    if (!today) return "0";
    const up = (BigInt(today) * 104n) / 100n;
    return (((up + STEP - 1n) / STEP) * STEP).toString();
  }, [triggerRaw, today]);

  const book = useQuery<BookResponse>(chosen ? `book:${chosen.address}:${side}` : null, () => api.book(chosen!.address, side));

  const q = String(Math.round(hours) * 1_000_000);
  // Who would sign, when someone is logged in: the preview of a lock or a view then counts only the
  // accounts this wallet does not have yet, so "Deposit, comes back" is this wallet's real figure
  // (the engine's change of Dec 8; with no wallet it assumes a first lock). A rule's preview is asked
  // without it: its deposit is shown nowhere.
  const owner = useWalletAddress();
  const bookStamp = book.data?.updatedTs;
  const target = chosen?.address;

  // Figures for another chip, month or kind of sentence are never shown as this one's.
  useEffect(() => {
    setPreview(undefined);
    setWaiting(undefined);
  }, [target, side, kind, owner]);

  useEffect(() => {
    if (!target) return;
    const mine = ++ticket.current;
    setSettling(true);
    const t = setTimeout(() => {
      const ask =
        kind === "if"
          ? api
              .preview<IntentPreview>({
                kind: "intent",
                series: target,
                side: "long",
                q,
                maxPrice: trigger,
                expiry: Math.floor(Date.now() / 1000) + 30 * 86_400,
              })
              .then((w) => {
                if (mine === ticket.current) setWaiting(w);
              })
          : api.preview<TradePreview>({ kind: "trade", series: target, side, action: "buy", q, daily, owner: owner ?? undefined }).then((p) => {
              if (mine === ticket.current) setPreview(p);
            });
      ask
        .catch(() => {
          // No figures are better than figures for a different amount.
          if (mine !== ticket.current) return;
          setPreview(undefined);
          setWaiting(undefined);
        })
        .finally(() => {
          if (mine === ticket.current) setSettling(false);
        });
    }, 90);
    return () => clearTimeout(t);
  }, [target, side, kind, daily, q, trigger, bookStamp, owner]);

  const quote = chosen?.quote;
  // The engine buys all the hours at or under the ceiling, or none of them. The preview says the
  // dearest price these hours need, so the page can tell before anything is signed.
  const capBlocks = cap !== null && kind !== "if" && Boolean(preview?.ok) && BigInt(preview?.worstPrice ?? "0") > BigInt(cap);
  // An open book also takes the order when there are simply not enough hours on offer (a thin or
  // empty book, where the preview cannot fill): it takes what sells at or under the price and the
  // remainder waits. That is when an order that waits is most useful.
  // (only that reason: a market that is closed or a month that is over is not "wait for a seller")
  const thin = cap !== null && kind !== "if" && preview !== undefined && !preview.ok && (preview.error ?? "NotEnoughLiquidity") === "NotEnoughLiquidity";
  // a price of your own that these hours cannot be had at right now
  const tooLow = capBlocks || thin;
  const rests = tooLow && book.data?.openBook === true;
  // What the sentence says: the rule's trigger, a price of your own, or what is on offer. A price
  // of your own is said as it was chosen even when sellers are cheaper (his catch, Dec 7: pressing
  // $5.44 read "$5.43", the average, as if the press had not worked). It is the most an hour costs;
  // what is paid is the line under the sentence, and it can only be less.
  const price =
    kind === "if" ? trigger : cap !== null ? rateOf(side, cap, chosen) : rateOf(side, preview?.avgPrice ?? (side === "long" ? quote?.longPrice : quote?.shortPrice), chosen);
  const ready = !settling && !capBlocks && (kind === "if" ? Boolean(waiting?.ok) : Boolean(preview?.ok));

  return {
    kind,
    setKind,
    lean,
    setLean,
    side,
    daily,
    series: chosen,
    months: series,
    setSeries: setAddress,
    hours,
    setHours: (h) => setHoursRaw(Math.max(HOURS_MIN, Math.min(HOURS_MAX, Math.round(h)))),
    q,
    trigger,
    setTrigger: (micro) => setTrigger(micro),
    cap,
    setCap,
    capBlocks,
    tooLow,
    rests,
    preview,
    waiting,
    settling,
    book: book.data,
    price,
    ready,
  };
}

/** The sentence as plain text, for the sign sheet and for rows in Yours. */
/** One piece of a sentence said back: plain words, or a value ("ctx" what and when, "num" a figure). */
export type SayPart = string | { v: string; kind: "ctx" | "num" };

/** The sentence as it stands, in pieces, so a sheet can say it back with its values marked. */
export function sayParts(lock: Lock, gpuName: string): SayPart[] {
  const month: SayPart = { v: monthWord(lock.series), kind: "ctx" };
  const chip: SayPart = { v: gpuName, kind: "ctx" };
  const hours: SayPart = { v: String(lock.hours), kind: "num" };
  const hrs = lock.hours === 1 ? " hour" : " hours";
  const at: SayPart = { v: lock.price ? usd(lock.price) : "…", kind: "num" };
  if (lock.kind === "income")
    return ["Lock my ", month, " ", chip, " income at ", at, " for ", hours, `${hrs}.`];
  if (lock.kind === "view") {
    const lean: SayPart = { v: lock.lean, kind: "ctx" };
    return ["I think ", month, " ", chip, " gets ", lean, ". Back ", hours, `${hrs} at `, at, "."];
  }
  if (lock.kind === "if") return ["If ", chip, " passes ", at, ", lock my ", month, " cost for ", hours, `${hrs}.`];
  return ["Lock my ", month, " ", chip, " cost at ", at, " for ", hours, `${hrs}.`];
}


/** "January" from "January 2027". */
export function monthWord(s: SeriesItem | undefined): string {
  return s ? s.monthLabel.split(" ")[0] ?? s.monthLabel : "";
}
