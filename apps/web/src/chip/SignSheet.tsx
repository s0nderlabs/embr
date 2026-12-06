import { useEffect, useState, useRef } from "react";
import { type ConfigResponse, type ErrorCode, explorerTx, type GpuId, gpuLabel, sol, type TradePreview, usd } from "@embr/client";
import { Burst } from "../fx/Cursor";
import { cue } from "../fx/sound";
import { useStage } from "../lib/stage";
import { act, LIVE, STEP_WORDS } from "../lib/act";
import { api, useQuery } from "../lib/data";
import { openWalletSheet } from "../wallet/store";
import { type Lock, monthWord, sayParts, toNum, setAside } from "./model";
import { Picker } from "./Picker";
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
  const { fx } = useStage();
  const [why, setWhy] = useState<string>("");
  const [holding, setHolding] = useState(false);
  // live only: the step the transaction is on, in plain words, and its signature once it lands
  const [step, setStep] = useState<string | null>(null);
  const [sig, setSig] = useState<string | null>(null);
  const config = useQuery<ConfigResponse>("config", () => api.config());
  const p = lock.preview;
  const paidNow = paidBack(p);

  // true from the hold until the wallet and the chain have answered, whatever the sheet does meanwhile
  const inFlight = useRef(false);
  useEffect(() => {
    if (open) {
      // closed and reopened while the wallet is still deciding: it is still signing, not a fresh review
      // (a second hold here would send a second transaction)
      setPhase(inFlight.current ? "signing" : "review");
      setHolding(false);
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
  // Pro, on a market that takes waiting orders: a price too low to fill now rests in the book (a limit order)
  const rests = lock.rests && lock.cap !== null;
  const aside = rests && lock.cap ? setAside(lock.cap, lock.q) : "0";

  async function sign() {
    // a disabled button still gets pointer events, so the hold could finish on it: the guard lives here too
    if (!lock.series || !wallet || (!lock.ready && !rests) || phase === "signing" || inFlight.current) return;
    inFlight.current = true;
    setPhase("signing");
    setStep(null);
    setSig(null);
    const base = { owner: wallet, series: lock.series.address, q: lock.q };
    // The most this may fill at is the dearest price the sheet showed: if the book moves first, it
    // does not sign. A ceiling set in Pro can only lower that, never raise it above what was shown
    // (a ceiling above the shown price would let a moved book fill past "You pay now").
    const shown = p?.ok ? p.worstPrice : null;
    const cap = shown ? { maxPrice: lock.cap && BigInt(lock.cap) < BigInt(shown) ? lock.cap : shown } : {};
    try {
      // lab: the mock; live: a real transaction the connected wallet signs (src/lib/act.ts)
      // an order that waits: it takes whatever already sells at or under the price, and rests the remainder
      const best = lock.book?.asks[0]?.price;
      const res = await act(
        rests && lock.cap
          ? { type: "placeLimit", ...base, side: lock.side, way: "buy", price: lock.cap, postOnly: !(best && BigInt(best) <= BigInt(lock.cap)) }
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
  const blocked = (!lock.ready && !rests) || !wallet;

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
            <h3>{rests ? "Order placed." : waits ? "Rule set." : lock.kind === "view" ? "Done." : "Locked."}</h3>
            <p>
              {rests
                ? `It waits in Yours, under Waiting. When someone sells ${gpuLabel(gpu)} hours for ${monthWord(lock.series)} at ${usd(lock.cap ?? "0")}, they are yours to withdraw there. Cancel any time and get the rest back.`
                : waits
                ? `It waits in Yours. If ${gpuLabel(gpu)} passes ${usd(lock.trigger)}, it locks ${lock.hours} hours for ${monthWord(lock.series)}.`
                : lock.kind === "view"
                  ? `${lock.hours} ${gpuLabel(gpu)} hours for ${monthWord(lock.series)}. It sits in Yours, and you can sell back any time.`
                  : `${lock.hours} ${gpuLabel(gpu)} hours for ${monthWord(lock.series)}. It sits in Yours now and pays out every day of the month.`}
            </p>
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
            <p className="sign-eyebrow">Before you sign</p>
            <h3 className="sign-say">
              {rests ? (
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
              <span className="sign-sub">{rests ? "Set aside now at most, in test dollars" : waits ? "Set aside now, in test dollars" : "You pay now, in test dollars"}</span>
              <span className="sign-amount tnum">{rests ? <Roll text={usd(aside)} /> : waits ? (w ? <Roll text={usd(w.escrowUsd)} /> : "…") : p ? <Roll text={usd(p.cost)} /> : "…"}</span>
            </div>
            {/* late in a month the same transaction pays back the days already past */}
            {p && paidNow > 0n && !rests ? (
              <p className="sign-back">
                <b className="tnum">{usd(paidNow)}</b> of it comes straight back.
              </p>
            ) : null}

            {waits || rests ? null : (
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

            {rests ? (
              <dl className="sign-rows">
                <div>
                  <dt>Your price, per hour</dt>
                  <dd className="tnum">{usd(lock.cap ?? "0")}</dd>
                </div>
                <div>
                  <dt>On offer now, from</dt>
                  <dd className="tnum">{lock.book?.asks[0] ? usd(lock.book.asks[0].price) : "nothing"}</dd>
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
                {lock.cap && !waits ? (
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
                : rests
                  ? "Nothing is bought until someone sells at your price. Your first order on a market also takes a seat there: about 0.0022 SOL, once."
                  : waits
                  ? "Nothing is bought until the price gets there. You can cancel the rule any time and get everything back."
                  : p && !p.ok
                    ? (WHY[p.error ?? "NotEnoughLiquidity"] ?? "This cannot be filled right now.")
                    : lock.kind === "view"
                      ? "Fully backed, so nothing can be liquidated. You can sell any time."
                      : "This locks the market rate, not your own bill. Fully backed, so nothing can be liquidated, and you can sell any time."}
            </p>

            {wallet ? (
              <button
                type="button"
                className="hold"
                data-cur="Hold"
                disabled={blocked || phase === "signing"}
                data-holding={(holding && !blocked && phase !== "signing") || undefined}
                data-busy={phase === "signing" || undefined}
                onPointerDown={() => {
                  if (!blocked && phase !== "signing") setHolding(true);
                }}
                onPointerUp={() => setHolding(false)}
                onPointerLeave={() => setHolding(false)}
                onPointerCancel={() => setHolding(false)}
                onContextMenu={(e) => e.preventDefault()}
                // Keyboard and switch users cannot hold: a plain activation signs.
                onClick={(e) => {
                  if (e.detail === 0) void sign();
                }}
              >
                <i
                  className="hold-fill"
                  onAnimationEnd={() => {
                    setHolding(false);
                    void sign();
                  }}
                />
                <span>{phase === "signing" ? (step ?? "Signing…") : phase === "failed" ? "Hold to try again" : rests ? "Hold to place the order" : waits ? "Hold to set the rule" : lock.kind === "view" ? "Hold to buy" : "Hold to lock"}</span>
              </button>
            ) : (
              <button type="button" className="pill" data-kind="prime" onClick={openWalletSheet}>
                Log in to lock
              </button>
            )}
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
