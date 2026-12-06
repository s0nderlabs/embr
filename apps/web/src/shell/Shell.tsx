import { type HoldingsResponse, usd } from "@embr/client";
import { api, useQuery } from "../lib/data";
import { setStage, useStage, walletOf } from "../lib/stage";
import "./shell.css";

/** What you have to spend, or the way in when logged out. */
export function Balance() {
  const stage = useStage();
  const wallet = walletOf(stage);
  const holdings = useQuery<HoldingsResponse>(wallet ? `holdings:${wallet}` : null, () => api.holdings(wallet!));
  if (!wallet) {
    return (
      // The lab has no login sheet yet: this stands in for it.
      <button type="button" className="bal" onClick={() => setStage({ wallet: "fixture" })}>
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
      <b className="tnum">{holdings.data ? usd(holdings.data.tusd) : "…"}</b>
    </button>
  );
}
