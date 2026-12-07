import react from "@vitejs/plugin-react";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { embrDocs } from "./docs-plugin.ts";

const here = dirname(fileURLToPath(import.meta.url));
const FEEDBACK_DIR = resolve(here, ".feedback");
const INBOX = resolve(FEEDBACK_DIR, "inbox.jsonl");
const STATUS = resolve(FEEDBACK_DIR, "status.json");

/** Keys a note may carry. Anything else is dropped before it reaches the inbox. */
const NOTE_KEYS = ["type", "text", "target", "screen", "stage", "theme", "viewport", "url"] as const;
const MAX_TEXT = 2000;
const MAX_BODY = 64 * 1024;

function isLocalHost(host: string | undefined): boolean {
  if (!host) return false;
  const name = host.replace(/:\d+$/, "");
  return name === "localhost" || name === "127.0.0.1" || name.endsWith(".localhost");
}

function sameOrigin(req: IncomingMessage): boolean {
  const site = req.headers["sec-fetch-site"];
  const origin = req.headers.origin;
  // A browser page always sends one of these on a POST. Plain curl sends neither and is refused.
  if (site === undefined && origin === undefined) return false;
  if (site !== undefined && site !== "same-origin") return false;
  if (origin !== undefined) {
    try {
      if (new URL(origin).host !== req.headers.host) return false;
    } catch {
      return false;
    }
  }
  return true;
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
}

/**
 * Dev-only comment inbox for the lab (press c on a page). It only exists while `vite dev` runs,
 * only answers on localhost, and only takes same-origin JSON. A note is UI feedback and nothing else.
 */
function feedbackInbox(): Plugin {
  return {
    name: "embr-feedback-inbox",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? "").split("?")[0];
        if (url !== "/__notes" && url !== "/__notes/status") return next();
        if (!isLocalHost(req.headers.host)) return send(res, 404, { error: "NotFound" });

        if (url === "/__notes/status" && req.method === "GET") {
          let status: unknown = {};
          try {
            if (existsSync(STATUS)) status = JSON.parse(readFileSync(STATUS, "utf8"));
          } catch {
            status = {};
          }
          return send(res, 200, status);
        }

        if (url !== "/__notes" || req.method !== "POST") return send(res, 405, { error: "BadRequest" });
        if (!sameOrigin(req)) return send(res, 403, { error: "BadRequest", message: "same-origin only" });
        if (!(req.headers["content-type"] ?? "").startsWith("application/json")) {
          return send(res, 415, { error: "BadRequest", message: "json only" });
        }

        let raw = "";
        let tooBig = false;
        req.setEncoding("utf8");
        req.on("data", (chunk: string) => {
          raw += chunk;
          if (raw.length > MAX_BODY) tooBig = true;
        });
        req.on("end", () => {
          if (tooBig) return send(res, 413, { error: "BadRequest", message: "too large" });
          let body: Record<string, unknown>;
          try {
            body = JSON.parse(raw) as Record<string, unknown>;
          } catch {
            return send(res, 400, { error: "BadRequest", message: "bad json" });
          }
          const note: Record<string, unknown> = {};
          for (const k of NOTE_KEYS) if (body[k] !== undefined) note[k] = body[k];
          if (note.type !== "note" && note.type !== "go") return send(res, 400, { error: "BadRequest", message: "type" });
          if (typeof note.text === "string") note.text = note.text.slice(0, MAX_TEXT);
          // Written last so the page cannot choose them.
          note.id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
          note.at = new Date().toISOString();
          try {
            mkdirSync(FEEDBACK_DIR, { recursive: true });
            appendFileSync(INBOX, `${JSON.stringify(note)}\n`);
          } catch {
            return send(res, 500, { error: "Internal" });
          }
          send(res, 200, { ok: true, id: note.id });
        });
      });
    },
  };
}

/**
 * The generated client in packages/client reads process.env['NODE_ENV'], which a browser does not
 * have. Swap it for the build mode in that code only (same fix as apps/smoke).
 */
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

export default defineConfig(({ mode }) => ({
  plugins: [codamaNodeEnv(mode === "production" ? "production" : "development"), react(), embrDocs(), feedbackInbox()],
  server: { port: 5173, strictPort: false },
}));
