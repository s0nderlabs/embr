// Live events from GET /v1/stream (docs/CONTRACT.md section 6).
//
// subscribe() uses the browser's EventSource when present. EventSource cannot set headers, so the
// FIRST connect resumes with ?since=<id>; its own automatic reconnects send Last-Event-ID. If the
// browser gives up (readyState CLOSED), we reconnect ourselves with ?since=<last id> and backoff.
// Without EventSource (Bun, Node, the MCP agent) a fetch-stream reader is used, sending
// Last-Event-ID on every reconnect.
import { API_BASE_MOCK } from "./constants";
import type { SseEvent } from "./types";

export type SseStatus = "connecting" | "open" | "reconnecting" | "closed";

export interface SubscribeOptions {
  baseUrl?: string;
  /** Only this wallet's events plus public ones (fix, quote, book, series, demo). */
  wallet?: string;
  /** Resume after this event id ("slot:signature:n"). */
  since?: string;
  /** Force the fetch reader (false) or supply an EventSource implementation. Default: global EventSource if any. */
  eventSource?: typeof EventSource | false;
  fetch?: typeof fetch;
  /** First reconnect delay, doubled up to maxReconnectMs. Default 1000 / 15000. */
  reconnectMs?: number;
  maxReconnectMs?: number;
  onStatus?: (s: SseStatus) => void;
  onError?: (err: unknown) => void;
}

export interface Subscription {
  close(): void;
  readonly lastEventId: string | undefined;
}

function streamUrl(base: string, wallet?: string, since?: string): string {
  const p = new URLSearchParams();
  if (wallet) p.set("wallet", wallet);
  if (since) p.set("since", since);
  const s = p.toString();
  return `${base.replace(/\/+$/, "")}/v1/stream${s ? `?${s}` : ""}`;
}

/** Incremental text/event-stream parser. Feed it decoded chunks; it calls back once per complete event. */
export class SseParser {
  private buf = "";
  private data: string[] = [];
  private id: string | undefined;
  private event: string | undefined;
  constructor(private readonly onMessage: (m: { id?: string; event?: string; data: string }) => void) {}

  push(chunk: string): void {
    this.buf += chunk;
    let nl: number;
    while ((nl = this.buf.search(/\r\n|\n|\r/)) >= 0) {
      const line = this.buf.slice(0, nl);
      const sepLen = this.buf.startsWith("\r\n", nl) ? 2 : 1;
      this.buf = this.buf.slice(nl + sepLen);
      this.line(line);
    }
  }

  private line(line: string): void {
    if (line === "") {
      if (this.data.length) {
        const msg: { id?: string; event?: string; data: string } = { data: this.data.join("\n") };
        if (this.id !== undefined) msg.id = this.id;
        if (this.event !== undefined) msg.event = this.event;
        this.onMessage(msg);
      }
      this.data = [];
      this.event = undefined;
      return;
    }
    if (line.startsWith(":")) return; // comment / keepalive
    const i = line.indexOf(":");
    const field = i < 0 ? line : line.slice(0, i);
    let value = i < 0 ? "" : line.slice(i + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "data") this.data.push(value);
    else if (field === "id") this.id = value;
    else if (field === "event") this.event = value;
  }
}

export function subscribe(opts: SubscribeOptions, onEvent: (e: SseEvent, id: string | undefined) => void): Subscription {
  const base = opts.baseUrl ?? API_BASE_MOCK;
  const ES = opts.eventSource === false ? undefined : (opts.eventSource ?? (globalThis as { EventSource?: typeof EventSource }).EventSource);
  const minDelay = opts.reconnectMs ?? 1000;
  const maxDelay = opts.maxReconnectMs ?? 15000;
  let lastId = opts.since;
  let closed = false;
  let delay = minDelay;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const status = (s: SseStatus) => opts.onStatus?.(s);

  const deliver = (data: string, id: string | undefined) => {
    if (id) lastId = id;
    let ev: SseEvent;
    try {
      ev = JSON.parse(data) as SseEvent;
    } catch (e) {
      opts.onError?.(e);
      return;
    }
    onEvent(ev, id);
  };

  const scheduleReconnect = (start: () => void) => {
    if (closed) return;
    status("reconnecting");
    timer = setTimeout(start, delay);
    delay = Math.min(delay * 2, maxDelay);
  };

  // ---- EventSource path (browsers)
  if (ES) {
    let es: EventSource | undefined;
    const start = () => {
      if (closed) return;
      status("connecting");
      es = new ES(streamUrl(base, opts.wallet, lastId));
      es.onopen = () => {
        delay = minDelay;
        status("open");
      };
      es.onmessage = (m: MessageEvent) => deliver(String(m.data), m.lastEventId || undefined);
      es.onerror = (err) => {
        opts.onError?.(err);
        if (es && es.readyState === 2 /* CLOSED */) {
          es.close();
          scheduleReconnect(start);
        } else {
          status("reconnecting"); // the browser retries itself with Last-Event-ID
        }
      };
    };
    start();
    return {
      close() {
        closed = true;
        if (timer) clearTimeout(timer);
        es?.close();
        status("closed");
      },
      get lastEventId() {
        return lastId;
      },
    };
  }

  // ---- fetch-stream path (Bun, Node, agents)
  const f = opts.fetch ?? globalThis.fetch.bind(globalThis);
  let ctrl: AbortController | undefined;
  let first = true;
  const start = async () => {
    if (closed) return;
    status("connecting");
    ctrl = new AbortController();
    try {
      const headers: Record<string, string> = { accept: "text/event-stream" };
      // First connect resumes with ?since; reconnects use the Last-Event-ID header.
      const url = streamUrl(base, opts.wallet, first ? lastId : undefined);
      if (!first && lastId) headers["last-event-id"] = lastId;
      first = false;
      const res = await f(url, { headers, signal: ctrl.signal });
      if (!res.ok || !res.body) throw new Error(`stream HTTP ${res.status}`);
      delay = minDelay;
      status("open");
      const parser = new SseParser((m) => deliver(m.data, m.id));
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parser.push(dec.decode(value, { stream: true }));
      }
      if (!closed) scheduleReconnect(() => void start());
    } catch (err) {
      if (closed) return;
      opts.onError?.(err);
      scheduleReconnect(() => void start());
    }
  };
  void start();
  return {
    close() {
      closed = true;
      if (timer) clearTimeout(timer);
      ctrl?.abort();
      status("closed");
    },
    get lastEventId() {
      return lastId;
    },
  };
}
