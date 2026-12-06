/*
  Mount once in App: the connect sheet, and in a live build the real wallet layer.
  The lab (mock) never loads LiveWallet, so Privy and the wallet adapters stay out of it.
*/
import { lazy, Suspense } from "react";
import { ConnectSheet } from "./ConnectSheet";
import { MOCK } from "./mode";

const LiveWallet = MOCK ? null : lazy(() => import("./LiveWallet"));

export function WalletRoot() {
  return (
    <>
      {LiveWallet ? (
        <Suspense fallback={null}>
          <LiveWallet />
        </Suspense>
      ) : null}
      <ConnectSheet />
    </>
  );
}
