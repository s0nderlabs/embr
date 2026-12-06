// Env vars the wallet layer reads (merged into vite's ImportMetaEnv).
interface ImportMetaEnv {
  readonly VITE_EMBR_LIVE?: string;
  readonly VITE_PRIVY_APP_ID?: string;
}
