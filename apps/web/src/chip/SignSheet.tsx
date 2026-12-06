import { useEffect, useState } from "react";
import { type ErrorCode, type GpuId, gpuLabel, sol, usd } from "@embr/client";
import { api } from "../lib/data";
import { type Lock, monthWord, sayParts, toNum } from "./model";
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
  const [why, setWhy] = useState<string>("");
  const [holding, setHolding] = useState(false);
  const p = lock.preview;

  useEffect(() => {
    if (open) {
      setPhase("review");
      setHolding(false);
    }
  }, [open]);

  const said = sayParts(lock, gpuLabel(gpu));
  // the two ends of what can happen, drawn to scale on one bar
  const lose = p?.ok ? toNum(p.maxLoss) : 0;
  const gain = p?.ok ? toNum(p.bestCase) : 0;
  const waits = lock.kind === "if";
  const w = lock.waiting;

  async function sign() {
    // a disabled button still gets pointer events, so the hold could finish on it: the guard lives here too
    if (!lock.series || !wallet || !lock.ready || phase === "signing") return;
    setPhase("signing");
    const base = { owner: wallet, series: lock.series.address, q: lock.q };
    // the most this may fill at is the worst price the sheet showed: if the book moves first, it does not sign
    const cap = p?.ok ? { maxPrice: p.worstPrice } : {};
    try {
      const res = await api.mock.action(
        lock.kind === "income"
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
      );
      if (res.ok) setPhase("done");
      else {
        setWhy(WHY[res.error] ?? "That did not go through. Nothing was taken.");
        setPhase("failed");
      }
    } catch {
      setWhy("That did not go through. Nothing was taken.");
      setPhase("failed");
    }
  }

  // Never sign while the figures on the sheet are a step behind the sentence.
  const blocked = !lock.ready || !wallet;

  return (
    <Picker open={open} onClose={onClose} mode="sheet" label="Before you sign" width={460}>
      <div className="sign" data-phase={phase}>
        {phase === "done" ? (
          <div className="sign-done">
            <span className="sign-check" aria-hidden="true">
              <svg viewBox="0 0 48 48">
                <path d="M14 25.5 21 32l13.5-15" />
              </svg>
            </span>
            <h3>{waits ? "Rule set." : lock.kind === "view" ? "Done." : "Locked."}</h3>
            <p>
              {waits
                ? `It waits in Yours. If ${gpuLabel(gpu)} passes ${usd(lock.trigger)}, it locks ${lock.hours} hours for ${monthWord(lock.series)}.`
                : lock.kind === "view"
                  ? `${lock.hours} ${gpuLabel(gpu)} hours for ${monthWord(lock.series)}. It sits in Yours, and you can sell back any time.`
                  : `${lock.hours} ${gpuLabel(gpu)} hours for ${monthWord(lock.series)}. It sits in Yours now and pays out every day of the month.`}
            </p>
            <button type="button" className="pill" data-kind="prime" onClick={onClose}>
              Done
            </button>
          </div>
        ) : (
          <>
            <p className="sign-eyebrow">Before you sign</p>
            <h3 className="sign-say">
              {said.map((x, n) =>
                typeof x === "string" ? (
                  x
                ) : (
                  <span key={n} className="sign-v tnum" data-kind={x.kind}>
                    {x.v}
                  </span>
                ),
              )}
            </h3>

            <div className="sign-hero">
              <span className="sign-sub">{waits ? "Set aside now, in test dollars" : "You pay now, in test dollars"}</span>
              <span className="sign-amount tnum">{waits ? (w ? <Roll text={usd(w.escrowUsd)} /> : "…") : p ? <Roll text={usd(p.cost)} /> : "…"}</span>
            </div>

            {waits ? null : (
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

            <p className="sign-note">
              {phase === "failed"
                ? why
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
                <span>{phase === "signing" ? "Signing…" : phase === "failed" ? "Hold to try again" : waits ? "Hold to set the rule" : lock.kind === "view" ? "Hold to buy" : "Hold to lock"}</span>
              </button>
            ) : (
              <button type="button" className="pill" data-kind="prime" disabled>
                Log in to lock
              </button>
            )}
          </>
        )}
      </div>
    </Picker>
  );
}
