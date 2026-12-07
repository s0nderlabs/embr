/*
  The lab's own chrome: the mock control panel and the comment tool.
  Loaded only in dev or a mock build, and shown only when the API says it is the mock.

  Two layers of state, one panel:
  - the WORLD (money: trades, payouts, rules) lives in the mock server; the panel only pokes it
    (tick, reset, actions) and the app hears about it the honest way, over live events.
  - the STAGE (theme, chip, wallet persona, place) lives in the browser.
*/
import { useCallback, useEffect, useMemo, useState } from "react";
import type { GpuId } from "@embr/client";
import { api, invalidate, useQuery } from "../lib/data";
import { getStage, setStage, type ThemeChoice, useStage, type WalletPersona } from "../lib/stage";
import { guideOnLoad, openGuide, openTour, setGuideOnLoad } from "../guide/Guide";
import { Feedback } from "./Feedback";
import "./lab.css";

const THEMES: { key: ThemeChoice; name: string }[] = [
  { key: "system", name: "Device" },
  { key: "light", name: "Light" },
  { key: "dark", name: "Dark" },
  { key: "glass", name: "Glass" },
];
const WALLETS: { key: WalletPersona; name: string }[] = [
  { key: "fixture", name: "Logged in" },
  { key: "none", name: "Logged out" },
];

/**
 * The app at a phone's size, the way lsa's lab shows it: one plain column in the middle of the
 * window, no drawn phone around it. It is a real second page (an iframe 393 wide), so the phone
 * layout rules fire exactly as they do on a phone: a narrow div in a wide window would not
 * trigger them. It follows the stage in the panel; what you tap inside it stays inside it.
 */
/**
 * A key pressed while the phone view has the focus happens inside its frame and never reaches the
 * lab. Pass the lab's own keys on (C to comment, Esc, the backtick and the rest), unless something
 * in the phone is being typed in. Called on every load: each page the frame loads is a new window.
 */
function hearKeys(frame: HTMLIFrameElement) {
  frame.contentWindow?.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement | null;
    const typed = Boolean(t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable));
    if (typed || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key !== "Escape" && !"`.cCnpPmM".includes(e.key)) return;
    window.dispatchEvent(new KeyboardEvent("keydown", { key: e.key }));
  });
}

function PhoneFrame() {
  const stage = useStage();
  const src = useMemo(() => {
    const q = new URLSearchParams({
      solo: "1",
      bare: "1",
      device: "desktop",
      frame: "phone",
      theme: stage.theme,
      gpu: stage.gpu,
      panel: stage.panel,
      mode: stage.mode,
    });
    return `${location.pathname}?${q.toString()}`;
  }, [stage.theme, stage.gpu, stage.panel, stage.mode]);
  return (
    <div className="lab-device">
      <div className="lab-phone">
        <iframe key={src} src={src} title="embr at phone size" onLoad={(e) => hearKeys(e.currentTarget)} />
        {/* what an iPhone 15 draws over every app: the time, the island, the signal, the home bar */}
        <div className="lab-status" aria-hidden="true">
          <b>9:41</b>
          <i className="lab-island" />
          <span>
            <svg viewBox="0 0 18 12" width="18" height="12">
              <rect x="0" y="8" width="3" height="4" rx="0.8" />
              <rect x="5" y="5.5" width="3" height="6.5" rx="0.8" />
              <rect x="10" y="3" width="3" height="9" rx="0.8" />
              <rect x="15" y="0" width="3" height="12" rx="0.8" />
            </svg>
            <svg viewBox="0 0 17 12" width="17" height="12">
              <path d="M8.5 2.3c2.3 0 4.4.9 6 2.4l1.1-1.2A10.4 10.4 0 0 0 8.5.6 10.4 10.4 0 0 0 1.4 3.5l1.1 1.2a8.7 8.7 0 0 1 6-2.4Zm0 3.7c1.3 0 2.5.5 3.4 1.3l1.1-1.2a6.6 6.6 0 0 0-9 0l1.1 1.2c.9-.8 2.1-1.3 3.4-1.3Zm0 3.6c-.7 0-1.3.3-1.7.7l1.7 1.7 1.7-1.7c-.4-.4-1-.7-1.7-.7Z" />
            </svg>
            <svg viewBox="0 0 27 13" width="27" height="13">
              <rect x="0.5" y="0.5" width="22" height="12" rx="3.6" fill="none" stroke="currentColor" strokeOpacity="0.4" />
              <rect x="2" y="2" width="19" height="9" rx="2.3" />
              <path d="M24 4.3v4.4c.8-.3 1.5-1.2 1.5-2.2S24.800 4.600 24 4.300Z" opacity="0.45" />
            </svg>
          </span>
        </div>
        <i className="lab-homebar" aria-hidden="true" />
      </div>
    </div>
  );
}

const TOOLS_KEY = "embr.lab.tools";
/** Whether the lab's own tools are showing. On unless they were put away here before. */
function toolsOn(): boolean {
  // asked for in the address: for this page only. It used to be saved too, so one tab opened with
  // ?tools=0 (a screenshot run, another session) hid the tools in his own lab tab (Dec 7).
  const asked = new URLSearchParams(location.search).get("tools");
  if (asked === "0" || asked === "1") return asked === "1";
  try {
    return localStorage.getItem(TOOLS_KEY) !== "off";
  } catch {
    return true;
  }
}
function saveTools(on: boolean): void {
  try {
    localStorage.setItem(TOOLS_KEY, on ? "on" : "off");
  } catch {
    /* blocked storage: the choice holds for this page */
  }
}

function typing(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return Boolean(t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable));
}

export default function LabChrome() {
  const stage = useStage();
  const config = useQuery("config", () => api.config());
  const [open, setOpen] = useState(false);
  // The whole lab (handle, panel, comment tool, its keys) can be put away and brought back with
  // the backtick key, or with ?tools=0 / ?tools=1. The choice is remembered on this machine.
  const [tools, setTools] = useState(toolsOn);
  const [commenting, setCommenting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  // Whether the welcome opens by itself on the next load. Read from where it is kept on every
  // draw (closing the welcome turns it off, and blocked storage cannot turn it on); pressing the
  // switch only asks for a redraw.
  const [, redraw] = useState(0);
  const onLoad = guideOnLoad();

  const say = useCallback((text: string) => {
    setToast(text);
    window.setTimeout(() => setToast((t) => (t === text ? null : t)), 2600);
  }, []);

  const tick = useCallback(async () => {
    try {
      const r = await api.mock.tick();
      say(`A demo day passed (day ${r.k}).`);
    } catch {
      say("The mock server did not answer.");
    }
  }, [say]);

  const reset = useCallback(async () => {
    try {
      await api.mock.reset();
      invalidate("");
      say("Mock world reset.");
    } catch {
      say("The mock server did not answer.");
    }
  }, [say]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "`") {
        setTools((on) => {
          saveTools(!on);
          return !on;
        });
        setOpen(false);
        setCommenting(false);
      } else if (!tools) return;
      else if (e.key === ".") setOpen((o) => !o);
      else if (e.key === "c" || e.key === "C") setCommenting((c) => !c);
      else if (commenting) return;
      else if (e.key === "n") void tick();
      else if (e.key === "p" || e.key === "P") setStage({ device: getStage().device === "phone" ? "desktop" : "phone" });
      else if (e.key === "m" || e.key === "M") setStage({ mode: getStage().mode === "pro" ? "say" : "pro" });
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [commenting, tick, tools]);

  // Second gate: a mock build pointed at the live API shows nothing and can poke nothing.
  if (config.data && !config.data.mock) return null;
  if (!tools) return null;

  const gpus = (config.data?.gpus ?? []).map((g) => ({ id: g.id as GpuId, name: g.label }));

  return (
    <>
      {stage.device === "phone" ? <PhoneFrame /> : null}
      <div id="embr-lab" data-open={open || undefined}>
        {!open ? (
          <button type="button" className="lab-handle" aria-label="Open the lab panel" onClick={() => setOpen(true)}>
            <i />
          </button>
        ) : (
          <aside className="lab-panel" aria-label="Lab panel">
            <header>
              <b>Lab</b>
              <button type="button" className="lab-x" aria-label="Close panel" onClick={() => setOpen(false)}>
                ×
              </button>
            </header>

            <h4>Look at it on</h4>
            <div className="lab-row">
              <button type="button" aria-pressed={stage.device === "desktop"} onClick={() => setStage({ device: "desktop" })}>
                Desktop
              </button>
              <button type="button" aria-pressed={stage.device === "phone"} onClick={() => setStage({ device: "phone" })}>
                Phone
              </button>
            </div>

            <h4>Show it as</h4>
            <div className="lab-row">
              {THEMES.map((t) => (
                <button key={t.key} type="button" aria-pressed={stage.theme === t.key} onClick={() => setStage({ theme: t.key })}>
                  {t.name}
                </button>
              ))}
            </div>
            <div className="lab-row">
              {gpus.map((g) => (
                <button key={g.id} type="button" aria-pressed={stage.gpu === g.id} onClick={() => setStage({ gpu: g.id })}>
                  {g.name}
                </button>
              ))}
            </div>
            <div className="lab-row">
              {WALLETS.map((w) => (
                <button key={w.key} type="button" aria-pressed={stage.wallet === w.key} onClick={() => setStage({ wallet: w.key })}>
                  {w.name}
                </button>
              ))}
            </div>

            <h4>The cursor, being tried</h4>
            <div className="lab-row">
              {(
                [
                  ["off", "System"],
                  ["arrow", "Arrow"],
                  ["flame", "Flame"],
                  ["lens", "Lens"],
                ] as const
              ).map(([key, name]) => (
                <button key={key} type="button" aria-pressed={stage.cursor === key} onClick={() => setStage({ cursor: key })}>
                  {name}
                </button>
              ))}
            </div>

            <h4>Effects, being tried</h4>
            <div className="lab-row">
              <button type="button" aria-pressed={stage.sound} onClick={() => setStage({ sound: !stage.sound })}>
                Sound
              </button>
              <button type="button" aria-pressed={stage.fx} onClick={() => setStage({ fx: !stage.fx })}>
                Motion extras
              </button>
            </div>

            <h4>The guide</h4>
            <div className="lab-row">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  openGuide();
                }}
              >
                Welcome
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  openTour();
                }}
              >
                Tour
              </button>
              <button
                type="button"
                aria-pressed={onLoad}
                onClick={() => {
                  setGuideOnLoad(!onLoad);
                  redraw((n) => n + 1);
                }}
              >
                On next load
              </button>
            </div>

            <h4>Make something happen</h4>
            <div className="lab-row">
              <button type="button" onClick={() => void tick()}>
                Next demo day <kbd>N</kbd>
              </button>
              <button type="button" onClick={() => void reset()}>
                Reset the mock
              </button>
            </div>

            <h4>Tell Claude</h4>
            <button
              type="button"
              className="lab-wide"
              onClick={() => {
                setOpen(false);
                setCommenting(true);
              }}
            >
              Comment on the screen <kbd>C</kbd>
            </button>

            <p className="lab-note">
              Sample data from the mock server. Nothing here is real money. This panel never ships. Press <kbd>`</kbd> to put all of this away, and again to bring it back.
            </p>
            <button type="button" className="lab-close" onClick={() => setOpen(false)}>
              Close panel <kbd>.</kbd>
            </button>
          </aside>
        )}
        {toast ? <div className="lab-toast">{toast}</div> : null}
      </div>
      <Feedback on={commenting} onOff={() => setCommenting(false)} />
    </>
  );
}
