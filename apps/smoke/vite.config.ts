import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// The Codama-generated client (packages/client/src/generated) reads process.env['NODE_ENV'],
// which neither the browser nor Vite's `define` (dotted form only) provides. Replace it at
// transform time, in that code only, instead of faking a global `process`.
function codamaNodeEnv(mode: string): Plugin {
  return {
    name: "embr-codama-node-env",
    enforce: "pre",
    transform(code, id) {
      if (!id.includes("/packages/client/src/generated/") || !code.includes("process.env")) return null;
      return { code: code.replace(/process\.env\[['"]NODE_ENV['"]\]|process\.env\.NODE_ENV/g, JSON.stringify(mode)), map: null };
    },
  };
}

// Static page; the API (CORS-allowed for this origin) and devnet RPC are called from the browser.
export default defineConfig(({ mode }) => ({
  plugins: [codamaNodeEnv(mode === "production" ? "production" : "development"), react()],
  server: { port: 5173, strictPort: true },
  build: { target: "es2022", sourcemap: false, chunkSizeWarningLimit: 4000 },
}));
