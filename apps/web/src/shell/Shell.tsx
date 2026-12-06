import { type HoldingsResponse, usd } from "@embr/client";
import { Roll } from "../chip/Roll";
import { api, useQuery } from "../lib/data";
import { setStage, useStage } from "../lib/stage";
import { openWalletSheet, useWalletAddress } from "../wallet/store";
import "./shell.css";

/** What you have to spend, or the way in when logged out. */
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
      <b className="tnum">{holdings.data ? <Roll text={usd(holdings.data.tusd)} /> : "…"}</b>
    </button>
  );
}
