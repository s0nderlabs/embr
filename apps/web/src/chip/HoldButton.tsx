import { type ReactNode, useState } from "react";

/**
 * Hold to sign: the one control that moves money. Pressing and holding fills it; when the fill
 * completes it fires once. Letting go early does nothing. Keyboard and switch users cannot hold, so
 * a plain activation (Enter, Space) fires too. Used by every sheet that signs, so a fix here
 * reaches all of them.
 */
export function HoldButton({ disabled, busy, onFire, children }: { disabled?: boolean; busy?: boolean; onFire: () => void; children: ReactNode }) {
  const [holding, setHolding] = useState(false);
  const off = Boolean(disabled) || Boolean(busy);
  return (
    <button
      type="button"
      className="hold"
      data-cur="Hold"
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
