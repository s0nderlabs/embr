import { useEffect, useState, useRef } from "react";
import { type ConfigResponse, type ErrorCode, explorerTx, type GpuId, gpuLabel, type OrdersResponse, OWN_PRICE_TRIGGER, sol, type TradePreview, usd } from "@embr/client";
import { Burst } from "../fx/Cursor";
import { cue } from "../fx/sound";
import { useStage } from "../lib/stage";
import { act, LIVE, STEP_WORDS } from "../lib/act";
import { api, useQuery } from "../lib/data";
import { openWalletSheet } from "../wallet/store";
import { canReview, type Lock, meetsBest, monthWord, ownPrice, rateOf, sayParts, toNum } from "./model";
import { Picker } from "./Picker";
import { HoldButton } from "./HoldButton";
import { Roll } from "./Roll";

type Phase = "review" | "signing" | "done" | "failed";

const WHY: Partial<Record<ErrorCode, string>> = {
  NotEnoughLiquidity: "There are not that many hours on offer right now. Try fewer hours.",
  InsufficientFunds: "You do not have enough test dollars for this.",
  WalletRejected: "You closed the wallet before signing. Nothing happened.",
  PriceAboveMax: "The price moved up before this could sign. Have another look.",
};

interface Props {
  open: boolean;
  onClose: () => void;
  lock: Lock;
  gpu: GpuId;
  wallet: string | null;
}

/** Before you sign: the sentence again, then what it costs and the most it can cost you. */
export function SignSheet({ open, onClose, lock, gpu, wallet }: Props) {
  const [phase, setPhase] = useState<Phase>("review");
  const { fx, mode } = useStage();
  const [why, setWhy] = useState<string>("");
  // live only: the step the transaction is on, in plain words, and its signature once it lands
  const [step, setStep] = useState<string | null>(null);
  const [sig, setSig] = useState<string | null>(null);
  /** what was signed, in the done screen's words */
  const [did, setDid] = useState<{ title: string; body: string } | null>(null);
  const config = useQuery<ConfigResponse>("config", () => api.config());
  const p = lock.preview;
  const paidNow = paidBack(p);

  // true from the hold until the wallet and the chain have answered, whatever the sheet does meanwhile
  const inFlight = useRef(false);
  useEffect(() => {
    // a press belongs to one opening of the sheet
    began.current = null;
    if (open) {
      // closed and reopened while the wallet is still deciding: it is still signing, not a fresh review
      // (a second hold here would send a second transaction)
      setPhase(inFlight.current ? "signing" : "review");
    } else if (phase === "done") {
      // the sheet said "it sits in Yours now": as it closes, the dock shows where that is
      window.dispatchEvent(new Event("embr:landed"));
    }
    // only the sheet opening or closing matters here, not each change of phase while it is open
    // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  }, [open]);

  const said = sayParts(lock, gpuLabel(gpu));
  // the two ends of what can happen, drawn to scale on one bar
  const lose = p?.ok ? toNum(p.maxLoss) : 0;
  const gain = p?.ok ? toNum(p.bestCase) : 0;
  const waits = lock.kind === "if";
  const w = lock.waiting;
  // The sentence, a lock at a price of your own that cannot be had yet: it waits for that price and
  // then locks (a rule that is always ready, with the price as the most it may pay).
  const pro = mode === "pro";
  const own = ownPrice(lock, pro);
  const hold = own?.is === "hold";
  // Otherwise, on a market that takes waiting orders: a price too low to fill now rests in the book (a limit order)
  const rests = own?.is === "rests";
  const aside = own && own.is !== "low" ? own.aside : "0";
  // The price as the sentence says it. Pro's ticket speaks in the token's own price; the sentence
  // speaks in the rate, which on the down side is a different figure, so the sheet follows whichever
  // of the two it was opened from (found Dec 7: the sentence said $5.39 and its sheet $5.41).
  const mine = usd(lock.price ?? "0");
  const yours = pro ? usd(lock.cap ?? "0") : mine;
  const best = lock.book?.asks[0]?.price;
  const offer = best ? usd(pro ? best : (rateOf(lock.side, best, lock.series) ?? best)) : "nothing";
  /** your price already meets the best seller: an order at it buys what is there at once */
  const meets = meetsBest(lock);
  // A wallet's first order on a market also takes its seat there, once. The API lists the markets
  // where this wallet holds a seat (it stays true after every order has filled and been withdrawn);
  // that list can trail a first order by about a minute, so an order or a fill of this wallet's on
  // this market counts too. Not known yet reads as "a first order", and the line stays.
  const placed = useQuery<OrdersResponse>(wallet && rests ? `orders:${wallet}` : null, () => api.orders(wallet!));
  const here = (o: { series: string; side: string }) => o.series === lock.series?.address && o.side === lock.side;
  // (`?? []`: an engine started before the seat list existed sends none; the lab's long-running mock is one)
  const seated = Boolean(placed.data && [...(placed.data.seats ?? []), ...placed.data.orders, ...placed.data.unsettled].some(here));
  // Which of the four things this sheet would sign, as it stands on screen now. The offers can
  // move while the button is held and turn it into another one (a lock into an order that waits):
  // what was on screen when the press began is the only thing a finished hold may sign.
  const variant = hold ? "hold" : rests ? (meets ? "rests, some now" : "rests") : waits ? "rule" : "now";
  /** What signing this sheet does, in the button's words ("Hold to …" logged in, "Log in to …" logged out). */
  const verb = hold ? "set it" : rests ? "place the order" : waits ? "set the rule" : lock.kind === "view" ? "buy" : "lock";
  const began = useRef<string | null>(null);

  async function sign() {
    // a disabled button still gets pointer events, so the hold could finish on it: the guard lives here too
    if (!lock.series || !wallet || !canReview(lock, pro) || phase === "signing" || inFlight.current) return;
    if (began.current !== null && began.current !== variant) {
      began.current = null;
      setWhy("The offers moved while you were holding, so this became a different order. Have another look.");
      setPhase("failed");
      return;
    }
    began.current = null;
    inFlight.current = true;
    setPhase("signing");
    setStep(null);
    setSig(null);
    // What the done screen says is fixed here, from what is being signed. Read later from the book
    // it described another order: a lock that filled moved the book, the same price then counted
    // as "cannot be had yet", and "Locked." turned into "It is waiting." (found Dec 7, signing every kind).
    const what = `${lock.hours} ${gpuLabel(gpu)} ${lock.hours === 1 ? "hour" : "hours"} for ${monthWord(lock.series)}`;
    setDid(
      hold
        ? { title: "It is waiting.", body: `It waits in Yours, under Waiting. When sellers offer ${what} at ${mine} or better, it locks and pays out every day. Cancel any time and get everything back.` }
        : rests
          ? {
              title: "Order placed.",
              // a price that already meets a seller buys those hours at once (checked live, Dec 7): only the rest waits
              body: meets
                ? `The hours on offer at ${yours} are yours now, in Yours. The rest waits there under Waiting until someone sells at that price. Cancel any time and get the rest back.`
                : `It waits in Yours, under Waiting. When someone sells ${gpuLabel(gpu)} hours for ${monthWord(lock.series)} at ${yours}, they are yours to withdraw there. Cancel any time and get the rest back.`,
            }
          : waits
            ? { title: "Rule set.", body: `It waits in Yours. If ${gpuLabel(gpu)} passes ${usd(lock.trigger)}, it locks ${lock.hours} ${lock.hours === 1 ? "hour" : "hours"} for ${monthWord(lock.series)}.` }
            : lock.kind === "view"
              ? { title: "Done.", body: `${what}. It sits in Yours, and you can sell back any time.` }
              : { title: "Locked.", body: `${what}. It sits in Yours now and pays out every day of the month.` },
    );
    const base = { owner: wallet, series: lock.series.address, q: lock.q };
    // The most this may fill at is the dearest price the sheet showed: if the book moves first, it
    // does not sign. A ceiling set in Pro can only lower that, never raise it above what was shown
    // (a ceiling above the shown price would let a moved book fill past "You pay now").
    const shown = p?.ok ? p.worstPrice : null;
    const cap = shown ? { maxPrice: lock.cap && BigInt(lock.cap) < BigInt(shown) ? lock.cap : shown } : {};
    try {
      // lab: the mock; live: a real transaction the connected wallet signs (src/lib/act.ts)
      // an order that waits: it takes whatever already sells at or under the price, and rests the remainder
      const res = await act(
        hold && lock.cap
          ? {
              type: "createIntent",
              ...base,
              side: lock.side,
              // "above one cent": every daily price is, so it is ready from the next one on, and the
              // price is the most it may pay (the program refuses a trigger of 0; one cent is its
              // smallest, checked live on devnet by the engine session, Dec 7)
              triggerKind: "above",
              triggerValue: OWN_PRICE_TRIGGER.toString(),
              maxPrice: lock.cap,
              daily: true,
              expiry: Math.floor(Date.now() / 1000) + 30 * 86_400,
            }
          : rests && lock.cap
          ? { type: "placeLimit", ...base, side: lock.side, way: "buy", price: lock.cap, postOnly: !meets }
          : lock.kind === "income"
          ? { type: "lockIncome", ...base, ...cap }
          : lock.kind === "view"
            ? { type: lock.side === "long" ? "buyLong" : "buyShort", ...base, ...cap, daily: false }
            : lock.kind === "if"
              ? {
                  type: "createIntent",
                  ...base,
                  side: "long",
                  triggerKind: "above",
                  triggerValue: lock.trigger,
                  maxPrice: lock.trigger,
                  daily: true,
                  expiry: w?.expiryTs ?? Math.floor(Date.now() / 1000) + 30 * 86_400,
                }
              : { type: "lockCost", ...base, ...cap },
        { onStep: (s) => setStep(STEP_WORDS[s]) },
      );
      setStep(null);
      if (res.ok) {
        setSig(res.signature);
        setPhase("done");
        cue("done");
      }
      else {
        setWhy(WHY[res.error] ?? res.message);
        setPhase("failed");
      }
    } catch {
      setStep(null);
      setWhy("That did not go through. Nothing was taken.");
      setPhase("failed");
    } finally {
      inFlight.current = false;
    }
  }

  // Never sign while the figures on the sheet are a step behind the sentence.
  const blocked = !canReview(lock, pro) || !wallet;

  return (
    <Picker open={open} onClose={onClose} mode="sheet" label="Before you sign" width={460}>
      <div className="sign" data-phase={phase}>
        {phase === "done" ? (
          <div className="sign-done">
            <span className="sign-check" aria-hidden="true">
              <svg viewBox="0 0 48 48">
                <path d="M14 25.5 21 32l13.5-15" />
              </svg>
              {fx ? <Burst /> : null}
            </span>
            <h3>{did?.title}</h3>
            <p>{did?.body}</p>
            {LIVE && sig && config.data ? (
              <a className="seen" data-cur="Open" href={explorerTx(sig, config.data.explorer)} target="_blank" rel="noreferrer">
                See it
              </a>
            ) : null}
            <button type="button" className="pill" data-kind="prime" onClick={onClose}>
              Done
            </button>
          </div>
        ) : (
          <>
            {/* everything to read scrolls here; the button under it does not (.sign-foot) */}
            <div className="sign-body">
            <p className="sign-eyebrow">Before you sign</p>
            <h3 className="sign-say">
              {rests && pro ? (
                <>
                  Buy{" "}
                  <span className="sign-v tnum" data-kind="num">
                    {lock.hours}
                  </span>{" "}
                  {monthWord(lock.series)} {gpuLabel(gpu)} {lock.side === "short" ? "down-side " : ""}hours when someone sells at{" "}
                  <span className="sign-v tnum" data-kind="num">
                    {usd(lock.cap ?? "0")}
                  </span>
                  .
                </>
              ) : (
                said.map((x, n) =>
                  typeof x === "string" ? (
                    x
                  ) : (
                    <span key={n} className="sign-v tnum" data-kind={x.kind}>
                      {x.v}
                    </span>
                  ),
                )
              )}
            </h3>

            <div className="sign-hero">
              <span className="sign-sub">{rests ? "Set aside now at most, in test dollars" : waits || hold ? "Set aside now, in test dollars" : "You pay now, in test dollars"}</span>
              <span className="sign-amount tnum">{rests || hold ? <Roll text={usd(aside)} /> : waits ? (w ? <Roll text={usd(w.escrowUsd)} /> : "…") : p ? <Roll text={usd(p.cost)} /> : "…"}</span>
            </div>
            {/* late in a month the same transaction pays back the days already past */}
            {p && paidNow > 0n && !rests && !hold ? (
              <p className="sign-back">
                <b className="tnum">{usd(paidNow)}</b> of it comes straight back.
              </p>
            ) : null}

            {waits || rests || hold ? null : (
              <div className="sign-range" aria-busy={p ? undefined : true}>
                <p className="sign-end">
                  <span>Most you can lose</span>
                  <b className="tnum">{p ? `\u2212${usd(p.maxLoss)}` : "…"}</b>
                </p>
                <p className="sign-end" data-up="">
                  <span>Best case</span>
                  <b className="tnum">{p ? `+${usd(p.bestCase)}` : "…"}</b>
                </p>
                <div className="sign-bar" aria-hidden="true">
                  <i data-dn="" style={{ flexGrow: lose || 1 }} />
                  <i data-up="" style={{ flexGrow: gain || 1 }} />
                </div>
              </div>
            )}

            {hold ? (
              <dl className="sign-rows">
                <div>
                  <dt>Locks when sellers offer</dt>
                  <dd className="tnum">{mine} or better</dd>
                </div>
                <div>
                  <dt>First tried</dt>
                  <dd>After the next daily price</dd>
                </div>
                <div>
                  <dt>Back to you if it is not used</dt>
                  <dd>All of it, after 30 days</dd>
                </div>
                <div>
                  <dt>Fees</dt>
                  <dd>
                    <span className="sign-free">Free</span>
                  </dd>
                </div>
              </dl>
            ) : rests ? (
              <dl className="sign-rows">
                <div>
                  <dt>Your price, per hour</dt>
                  <dd className="tnum">{yours}</dd>
                </div>
                <div>
                  <dt>On offer now, from</dt>
                  <dd className="tnum">{offer}</dd>
                </div>
                <div>
                  <dt>Back to you if you cancel</dt>
                  <dd>Whatever has not filled</dd>
                </div>
              </dl>
            ) : (
              <dl className="sign-rows">
                {waits ? (
                  <>
                    <div>
                      <dt>Back to you if it is not used</dt>
                      <dd className="tnum">{w ? usd(w.refundOnExpiry) : "…"}</dd>
                    </div>
                    <div>
                      <dt>Back to you when it locks</dt>
                      <dd className="tnum">{w ? usd(w.refundOnExecute) : "…"}</dd>
                    </div>
                  </>
                ) : lock.daily ? (
                  <div>
                    <dt>Paid out daily, about</dt>
                    <dd className="tnum">{p ? usd(p.dailyPayEstimate) : "…"}</dd>
                  </div>
                ) : null}
                {/* the ticket's own figure; the sentence already says its price */}
                {lock.cap && !waits && pro ? (
                  <div>
                    <dt>Pay at most, per hour</dt>
                    <dd className="tnum">{usd(lock.cap)}</dd>
                  </div>
                ) : null}
                <div>
                  <dt>Fees</dt>
                  <dd>{waits || (p && p.feeUsd === "0") ? <span className="sign-free">Free</span> : p ? usd(p.feeUsd) : "…"}</dd>
                </div>
                {waits ? null : (
                  <div>
                    <dt>Deposit, comes back</dt>
                    <dd className="tnum">{p ? sol(p.rentLamports) : "…"}</dd>
                  </div>
                )}
              </dl>
            )}

            <p className="sign-note">
              {phase === "failed"
                ? why
                : hold
                  ? "Nothing is bought until all of these hours can be had at your price. Then it locks and pays out every day. Cancel any time and get everything back."
                  : rests
                  ? `${meets ? "What sells at your price now is bought at once, and the rest waits for a seller." : "Nothing is bought until someone sells at your price."}${seated ? "" : " A wallet's first order on a market also takes a seat there: about 0.0022 SOL, once."}`
                  : waits
                  ? "Nothing is bought until the price gets there. You can cancel the rule any time and get everything back."
                  : p && !p.ok
                    ? (WHY[p.error ?? "NotEnoughLiquidity"] ?? "This cannot be filled right now.")
                    : lock.kind === "view"
                      ? "Fully backed, so nothing can be liquidated. You can sell any time."
                      : "This locks the market rate, not your own bill. Fully backed, so nothing can be liquidated, and you can sell any time."}
            </p>

            </div>
            {/* the one thing to press stays in reach however much stands above it */}
            <div className="sign-foot">
            {wallet ? (
              // the press begins here, on what the sheet shows at that moment (see `variant`)
              <span className="sign-hold" onPointerDownCapture={() => (began.current = variant)} onKeyDownCapture={(e) => !e.repeat && (began.current = variant)}>
              <HoldButton disabled={blocked} busy={phase === "signing"} onFire={() => void sign()}>
                {phase === "signing" ? (step ?? "Signing…") : phase === "failed" ? "Hold to try again" : `Hold to ${verb}`}
              </HoldButton>
              </span>
            ) : (
              <button type="button" className="pill" data-kind="prime" onClick={openWalletSheet}>
                Log in to {verb}
              </button>
            )}
            </div>
          </>
        )}
      </div>
    </Picker>
  );
}

/**
 * What a daily lock's own transaction pays straight back: the preview's `paidNow`, which is exactly
 * what stream_out pays at open. An engine that does not send it yet (an older mock) or "0": nothing
 * to say, so the line does not show.
 */
function paidBack(p: TradePreview | undefined): bigint {
  return p?.ok && /^\d+$/.test(String(p.paidNow ?? "")) ? BigInt(p.paidNow) : 0n;
}
