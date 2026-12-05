import { PrivyProvider } from "@privy-io/react-auth";
import { createSolanaRpc, createSolanaRpcSubscriptions } from "@solana/kit";
import { Component, StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./style.css";

// Show load-time failures on the page itself (a phone has no console).
function showFatal(msg: string) {
  let el = document.getElementById("fatal");
  if (!el) {
    el = document.createElement("pre");
    el.id = "fatal";
    el.style.cssText = "white-space:pre-wrap;color:#b3261e;background:#fff3f2;padding:12px;margin:12px;border-radius:8px;font-size:12px";
    document.body.prepend(el);
  }
  el.textContent += msg + "\n";
}
window.addEventListener("error", (e) => showFatal(`error: ${e.message}`));
window.addEventListener("unhandledrejection", (e) => showFatal(`unhandled: ${e.reason instanceof Error ? e.reason.message : String(e.reason)}`));

class Boundary extends Component<{ children: ReactNode }, { err: string | null }> {
  state = { err: null as string | null };
  static getDerivedStateFromError(e: unknown) {
    return { err: e instanceof Error ? `${e.message}\n${e.stack ?? ""}` : String(e) };
  }
  render() {
    return this.state.err ? <pre style={{ whiteSpace: "pre-wrap", padding: 12, fontSize: 12 }}>page error: {this.state.err}</pre> : this.props.children;
  }
}

const PRIVY_APP_ID = (import.meta.env.VITE_PRIVY_APP_ID as string | undefined) ?? "cmxacvilz01j60hjmqavbv4cx";
const DEVNET_HTTP = "https://api.devnet.solana.com";
const DEVNET_WS = "wss://api.devnet.solana.com";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Boundary>
    <PrivyProvider
      appId={PRIVY_APP_ID}
      config={{
        // Email only: Phantom and Solflare are connected directly through wallet-standard below,
        // so Privy never sits between the page and an extension wallet.
        loginMethods: ["email"],
        appearance: { walletChainType: "solana-only", landingHeader: "Sign in to embr (devnet)" },
        embeddedWallets: {
          solana: { createOnLogin: "users-without-wallets" },
          ethereum: { createOnLogin: "off" },
        },
        // Needed by Privy's own signing UI for the embedded wallet.
        solana: {
          rpcs: {
            "solana:devnet": { rpc: createSolanaRpc(DEVNET_HTTP), rpcSubscriptions: createSolanaRpcSubscriptions(DEVNET_WS) },
          },
        },
      }}
    >
      <App />
    </PrivyProvider>
    </Boundary>
  </StrictMode>,
);
