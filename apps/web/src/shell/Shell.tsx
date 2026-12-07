import { type HoldingsResponse, usd } from "@embr/client";
import { Roll } from "../chip/Roll";
import { api, useQuery } from "../lib/data";
import { setStage, useStage } from "../lib/stage";
import { openWalletSheet, useWalletAddress } from "../wallet/store";
import "./shell.css";

/** What you have to spend, or the way in when logged out. */
/**
 * The balance as the pill says it. From ten thousand up the cents go, so the pill stays a pill
 * beside the switch on a phone; they are cut off, never rounded, so it cannot show more than is held.
 */
function pillUsd(micro: string): string {
  const v = BigInt(micro);
  return v >= 10_000_000_000n ? usd(((v / 1_000_000n) * 1_000_000n).toString(), { decimals: 0 }) : usd(micro);
}

export function Balance() {
  const stage = useStage();
  const wallet = useWalletAddress();
  const holdings = useQuery<HoldingsResponse>(wallet ? `holdings:${wallet}` : null, () => api.holdings(wallet!));
  if (!wallet) {
    return (
      <button type="button" className="bal" onClick={openWalletSheet}>
        Log in
      </button>
    );
  }
  return (
    <button
      type="button"
      className="bal"
      title="Test dollars on devnet"
      aria-label="Your test dollars"
      aria-pressed={stage.panel === "yours"}
      onClick={() => setStage({ panel: stage.panel === "yours" ? "chart" : "yours" })}
    >
      <b className="tnum">{holdings.data ? <Roll text={pillUsd(holdings.data.tusd)} /> : "…"}</b>
    </button>
  );
}
