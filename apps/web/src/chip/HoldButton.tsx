import { type ReactNode, useState } from "react";

/**
 * Hold to sign: the one control that moves money. Pressing and holding fills it; when the fill
 * completes it fires once. Letting go early does nothing. Keyboard and switch users cannot hold, so
 * a plain activation (Enter, Space) fires too. Used by every sheet that signs, so a fix here
 * reaches all of them.
 *
 * `tone="sell"`: the same hold, filling in the app's red instead of its blue, for a sheet that
 * sells or ends something (his word, Dec 9: buying is a hold, so selling back is one too, "but
 * with redish color").
 */
export function HoldButton({ disabled, busy, tone, onFire, children }: { disabled?: boolean; busy?: boolean; tone?: "sell"; onFire: () => void; children: ReactNode }) {
  const [holding, setHolding] = useState(false);
  const off = Boolean(disabled) || Boolean(busy);
  return (
    <button
      type="button"
      className="hold"
      data-cur="Hold"
      data-tone={tone}
      disabled={off}
      data-holding={(holding && !off) || undefined}
      data-busy={busy || undefined}
      onPointerDown={() => {
        if (!off) setHolding(true);
      }}
      onPointerUp={() => setHolding(false)}
      onPointerLeave={() => setHolding(false)}
      onPointerCancel={() => setHolding(false)}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        if (e.detail === 0 && !off) onFire();
      }}
    >
      <i
        className="hold-fill"
        onAnimationEnd={() => {
          setHolding(false);
          // a disabled button still gets pointer events, so the hold could finish on it
          if (!off) onFire();
        }}
      />
      <span>{children}</span>
    </button>
  );
}
