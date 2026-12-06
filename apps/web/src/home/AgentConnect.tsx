/*
  Connect an agent (docs/CONTRACT.md section 8; missing from the web app until the Dec 7 devnet
  test: Yours could list and disconnect an agent, but nothing could start one).

  One sheet, three moments:
   1. what it is, and one press that proves this wallet is the owner (a signed message: no
      transaction, nothing spent);
   2. the agent's link, shown once with Copy, and the pocket it may spend from (a budget, the most
      per trade, trades a day, how long), funded with the same hold as any lock;
   3. done.
  The link carries the agent's secret, so it is never stored here and never shown again.
*/
import { useEffect, useState } from "react";
import { type ErrorCode, usd } from "@embr/client";
import { AgentIcon } from "../shell/NavIcon";
import { HoldButton } from "../chip/HoldButton";
import { Seg } from "../chip/parts";
import { Picker } from "../chip/Picker";
import { Roll } from "../chip/Roll";
import { Burst } from "../fx/Cursor";
import { cue } from "../fx/sound";
import { act, pairAgent, STEP_WORDS } from "../lib/act";
import { useCopy } from "../lib/copy";
import { api } from "../lib/data";
import { useStage } from "../lib/stage";

type Phase = "intro" | "pairing" | "pocket" | "funding" | "done";

const BUDGETS = [100, 250, 500];
const CAPS = [25, 50, 100];
const TRADES = [3, 5, 10];
const DAYS = [1, 7, 30];
const micro = (dollars: number) => String(dollars * 1_000_000);

function Choice<T extends number>({ label, of, value, onValue, say }: { label: string; of: T[]; value: T; onValue: (v: T) => void; say: (v: T) => string }) {
  return (
    <div className="agx-row">
      <span>{label}</span>
      <Seg label={label} of={of} value={value} onValue={onValue} say={say} />
    </div>
  );
}

/** A send that may have landed although nobody heard back: never throw the link away on these. */
const UNSURE: ErrorCode[] = ["RpcUnavailable", "BlockhashExpired"];

/*
  What must outlive the sheet AND the page it sits on (Yours is unmounted whenever another place is
  shown): the link that is given only once, and whether a pairing or a funding is still on its way.
  Kept in memory only, exactly as long as React state would have kept it, and dropped once funded.
*/
type Paired = { pubkey: string; url: string; owner: string; maybeLanded: boolean };
let held: Paired | null = null;
let inFlight = false;

export function AgentConnect({ wallet, open, onClose }: { wallet: string; open: boolean; onClose: () => void }) {
  const { fx } = useStage();
  const [phase, setPhase] = useState<Phase>(held ? "pocket" : "intro");
  const [why, setWhy] = useState<string | null>(null);
  // the agent belongs to the wallet that paired it: `owner` is checked again before any money moves.
  // `maybeLanded`: a funding send went unanswered once, so its link is never offered for dropping.
  const [agent, setAgentState] = useState<Paired | null>(held);
  const setAgent = (a: Paired | null) => {
    held = a;
    setAgentState(a);
  };
  const clip = useCopy();
  const [budget, setBudget] = useState(250);
  const [cap, setCap] = useState(50);
  const [trades, setTrades] = useState(5);
  const [days, setDays] = useState(7);
  const [step, setStep] = useState<string | null>(null);

  // A fresh start each time it opens, unless something is still on its way, or a link was given
  // and not yet funded (closing by mistake must not lose the only showing of the link).
  useEffect(() => {
    if (!open || inFlight) return;
    setWhy(null);
    clip.reset();
    // another wallet is logged in now: a link paired to the last one is not this wallet's to fund
    if (phase === "done" || !agent || agent.owner !== wallet) {
      setAgent(null);
      setPhase("intro");
    }
    // only the sheet opening matters here
    // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  }, [open]);

  // (every budget on offer is at least the largest limit per trade, so the two never need clamping)

  async function pair() {
    if (inFlight) return;
    inFlight = true;
    setWhy(null);
    setPhase("pairing");
    const r = await pairAgent(wallet);
    inFlight = false;
    if (!r.ok) {
      setWhy(r.message);
      setPhase("intro");
      return;
    }
    setAgent({ pubkey: r.agentPubkey, url: r.mcpUrl, owner: wallet, maybeLanded: false });
    setPhase("pocket");
    cue("set");
  }

  async function fund() {
    if (inFlight || !agent) return;
    if (agent.owner !== wallet) {
      // the wallet changed while the sheet stayed open: this agent was paired to the other one
      setAgent(null);
      setPhase("intro");
      setWhy("You switched wallets. Connect again with this one.");
      return;
    }
    inFlight = true;
    setWhy(null);
    setStep(null);
    setPhase("funding");
    const res = await act(
      {
        type: "createAgentAllowance",
        owner: wallet,
        agent: agent.pubkey,
        budget: micro(budget),
        capPerTrade: micro(cap),
        tradesPerDay: trades,
        endTs: Math.floor(Date.now() / 1000) + days * 86_400,
      },
      { onStep: (s) => setStep(STEP_WORDS[s]) },
    );
    setStep(null);
    const maybe = !res.ok && UNSURE.includes(res.error);
    let ok = res.ok;
    if (!res.ok) {
      // Whatever the failure says, look before asking for a second budget: a send nobody heard back
      // from may have landed, and a retry after that fails only because the pocket already exists.
      const there = await api.agentAllowances(wallet).catch(() => []);
      ok = there.some((x) => x.agent === agent.pubkey);
    }
    inFlight = false;
    if (ok) {
      setAgent(null);
      setPhase("done");
      cue("done");
    } else if (!res.ok) {
      if (maybe) setAgent({ ...agent, maybeLanded: true });
      setWhy(maybe ? "The network did not answer in time. Keep this link, look under Agent in a minute, and only then try again." : res.message);
      setPhase("pocket");
    }
  }

  const signing = phase === "funding";
  return (
    <Picker open={open} onClose={onClose} mode="sheet" label="Connect an agent" width={480}>
      <div className="sign agx" data-phase={phase}>
        {phase === "done" ? (
          <div className="sign-done">
            <span className="sign-check" aria-hidden="true">
              <svg viewBox="0 0 48 48">
                <path d="M14 25.5 21 32l13.5-15" />
              </svg>
              {fx ? <Burst /> : null}
            </span>
            <h3>Your agent is ready.</h3>
            <p>Ask it what it can lock on embr. It shows here under Agent, and you can disconnect it any time.</p>
            <button type="button" className="pill" data-kind="prime" onClick={onClose}>
              Done
            </button>
          </div>
        ) : phase === "intro" || phase === "pairing" ? (
          <>
            <p className="sign-eyebrow">Connect an agent</p>
            <h3 className="sign-say">Let an AI agent lock and trade for you.</h3>
            <ul className="agx-points">
              <li>It spends only from a budget you set, and asks you first for anything above your limit per trade.</li>
              <li>What it buys is yours. It cannot take money out.</li>
              <li>Disconnect it any time and the rest of the budget comes back.</li>
            </ul>
            <p className="sign-note">{why ?? "First your wallet signs a short message to show the agent is yours. Nothing is spent."}</p>
            <button type="button" className="pill agx-go" data-kind="prime" disabled={phase === "pairing"} aria-busy={phase === "pairing" || undefined} onClick={() => void pair()}>
              {phase === "pairing" ? "Waiting for your wallet…" : "Connect"}
            </button>
          </>
        ) : (
          <>
            <p className="sign-eyebrow">Its link, shown once</p>
            <div className="agx-link">
              <AgentIcon />
              <code className="tnum">{agent?.url}</code>
              <button type="button" className="mini" data-done={clip.state === "copied" || undefined} onClick={() => agent && void clip.copy(agent.url)}>
                {clip.state === "copied" ? "Copied" : "Copy"}
              </button>
            </div>
            <p className="agx-how">
              {clip.state === "failed" ? "Could not copy. Select the link and copy it by hand. " : ""}
              Paste it into Claude (Settings, Connectors, Add custom connector) or any app that takes an MCP link. Whoever has this link is your agent, so keep it to yourself.
            </p>

            <div className="sign-hero">
              <span className="sign-sub">Its budget, set aside now in test dollars</span>
              <span className="sign-amount tnum">
                <Roll text={usd(micro(budget))} />
              </span>
            </div>
            <div className="agx-rows">
              <Choice label="Budget" of={BUDGETS} value={budget} onValue={setBudget} say={(v) => `$${v}`} />
              <Choice label="Most per trade" of={CAPS} value={cap} onValue={setCap} say={(v) => `$${v}`} />
              <Choice label="Trades a day" of={TRADES} value={trades} onValue={setTrades} say={String} />
              <Choice label="Runs for" of={DAYS} value={days} onValue={setDays} say={(v) => (v === 1 ? "1 day" : `${v} days`)} />
            </div>
            <p className="sign-note">
              {why ?? "What it does not spend comes back when it ends or when you disconnect it."}
              {why && !signing && !agent?.maybeLanded ? (
                // a link that cannot be funded is left behind: a new one costs nothing
                <>
                  {" "}
                  <button
                    type="button"
                    className="agx-again"
                    onClick={() => {
                      setAgent(null);
                      setWhy(null);
                      clip.reset();
                      setPhase("intro");
                    }}
                  >
                    Start over with a new link
                  </button>
                </>
              ) : null}
            </p>
            <HoldButton busy={signing} onFire={() => void fund()}>
              {signing ? (step ?? "Signing…") : why ? "Hold to try again" : "Hold to fund the agent"}
            </HoldButton>
          </>
        )}
      </div>
    </Picker>
  );
}
