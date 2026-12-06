/*
  Mock or live. Decided once, at build time.

  Mock (the lab): the fixture wallet from the stage, every action goes to POST /v1/mock/action.
  Live (devnet): a real wallet (Phantom, Solflare, Privy email), every action is a real
  transaction built by @embr/client and signed by that wallet.

  - VITE_EMBR_MOCK=1          always mock
  - `vite dev`                mock, unless VITE_EMBR_LIVE=1 (to try real wallets locally against the live API)
  - a plain production build  live (needs VITE_EMBR_API_URL=https://api.embr.s0nderlabs.com)
*/
export const MOCK: boolean =
  import.meta.env.VITE_EMBR_MOCK === "1" || (import.meta.env.DEV && import.meta.env.VITE_EMBR_LIVE !== "1");

/** The public Privy app id (never the secret). The live API also serves it in /v1/config. */
export const PRIVY_APP_ID: string = import.meta.env.VITE_PRIVY_APP_ID ?? "cmxacvilz01j60hjmqavbv4cx";
