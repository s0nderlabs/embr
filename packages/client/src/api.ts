// Typed fetchers for the embr HTTP API (docs/CONTRACT.md section 5). No dependencies; uses
// the global fetch (browser, Bun, Node 18+). Every response is the exact wire shape from types.ts.
import { API_BASE_MOCK } from "./constants";
import type {
  ActivityItem,
  AgentPairResponse,
  AllowanceItem,
  ApiErrorBody,
  ApprovalItem,
  BookResponse,
  ComputeChainResponse,
  ConfigResponse,
  ErrorCode,
  ExplainResponse,
  FaucetRequest,
  FaucetResponse,
  ForecastItem,
  GpuId,
  HealthResponse,
  HoldingsResponse,
  IndexHistory,
  IndexToday,
  IntentItem,
  MethodResponse,
  MockAction,
  MockActionResponse,
  NewsItem,
  PositionItem,
  PreviewRequest,
  PreviewResponse,
  QuotesResponse,
  SeriesDetail,
  SeriesItem,
  Side,
  StatsResponse,
  StatusResponse,
  TradeItem,
  WhoRunsOnWhat,
  LabsAbout,
  OrdersResponse,
  LearnUpdated,
} from "./types";

export class EmbrApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly retryAt?: number;
  constructor(status: number, body: Partial<ApiErrorBody>) {
    super(body.message ?? body.error ?? `HTTP ${status}`);
    this.name = "EmbrApiError";
    this.status = status;
    this.code = (body.error as ErrorCode) ?? (status === 404 ? "NotFound" : status === 429 ? "RateLimited" : "Internal");
    if (body.retryAt !== undefined) this.retryAt = body.retryAt;
  }
}

export interface ApiOptions {
  /** Default http://localhost:8787 (the mock). Production: https://api.embr.s0nderlabs.com */
  baseUrl?: string;
  fetch?: typeof fetch;
}

type Query = Record<string, string | number | undefined | null>;

function qs(q: Query): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
}

export function createApi(opts: ApiOptions = {}) {
  const base = (opts.baseUrl ?? API_BASE_MOCK).replace(/\/+$/, "");
  const f = opts.fetch ?? globalThis.fetch.bind(globalThis);

  async function req<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const res = await f(base + path, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json: unknown = undefined;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      /* non-JSON body */
    }
    if (!res.ok) throw new EmbrApiError(res.status, (json as ApiErrorBody) ?? { message: text });
    return json as T;
  }
  const get = <T>(path: string, q: Query = {}) => req<T>("GET", path + qs(q));
  const post = <T>(path: string, body: unknown) => req<T>("POST", path, body);
  const enc = encodeURIComponent;

  return {
    baseUrl: base,

    config: () => get<ConfigResponse>("/v1/config"),
    /** Never throws for FaucetCooldown etc.: returns { error, retryAt? } (HTTP 429/403 bodies are passed through). */
    faucet: async (body: FaucetRequest): Promise<FaucetResponse> => {
      try {
        return await post<FaucetResponse>("/v1/faucet", body);
      } catch (e) {
        if (e instanceof EmbrApiError && ["FaucetCooldown", "FaucetCapReached", "RateLimited", "TurnstileFailed"].includes(e.code)) {
          return { error: e.code as "FaucetCooldown", ...(e.retryAt !== undefined ? { retryAt: e.retryAt } : {}) };
        }
        throw e;
      }
    },
    holdings: (owner: string) => get<HoldingsResponse>("/v1/holdings", { owner }),

    indexToday: (gpu: GpuId) => get<IndexToday>(`/v1/index/${enc(gpu)}/today`),
    indexHistory: (gpu: GpuId, range: { from?: number; to?: number } = {}) =>
      get<IndexHistory>(`/v1/index/${enc(gpu)}/history`, range),
    explain: (gpu: GpuId) => get<ExplainResponse>(`/v1/explain/${enc(gpu)}`),
    method: (gpu: GpuId) => get<MethodResponse>(`/v1/method/${enc(gpu)}`),
    /** Link to the evidence file (the route 302s to the files host). date = "YYYY-MM-DD". */
    evidenceUrl: (gpu: GpuId, date: string) => `${base}/v1/evidence/${enc(gpu)}/${enc(date)}`,
    demoEvidenceUrl: (series: string, day: number) => `${base}/v1/evidence/demo/${enc(series)}/${day}`,

    series: (q: { gpu?: GpuId } = {}) => get<SeriesItem[]>("/v1/series", q),
    seriesDetail: (address: string) => get<SeriesDetail>(`/v1/series/${enc(address)}`),
    quotes: (series: string) => get<QuotesResponse>(`/v1/quotes/${enc(series)}`),
    book: (series: string, side: Side) => get<BookResponse>(`/v1/book/${enc(series)}`, { side }),
    trades: (series: string, q: { side?: Side; limit?: number } = {}) => get<TradeItem[]>(`/v1/trades/${enc(series)}`, q),

    positions: (owner: string) => get<PositionItem[]>("/v1/positions", { owner }),
    /** Resting limit orders + fills waiting to be withdrawn (open-book markets). */
    orders: (owner: string) => get<OrdersResponse>("/v1/orders", { owner }),
    intents: (owner: string) => get<IntentItem[]>("/v1/intents", { owner }),
    activity: (q: { wallet?: string; limit?: number } = {}) => get<ActivityItem[]>("/v1/activity", q),
    stats: () => get<StatsResponse>("/v1/stats"),

    whoRunsOnWhat: () => get<WhoRunsOnWhat>("/v1/learn/who-runs-on-what"),
    news: (q: { gpu?: string } = {}) => get<NewsItem[]>("/v1/news", q),
    labs: () => get<LabsAbout>("/v1/learn/labs"),
    learnUpdated: () => get<LearnUpdated>("/v1/learn/updated"),
    computeChain: () => get<ComputeChainResponse>("/v1/phoenix/compute-chain"),
    forecasts: (q: { gpu?: string } = {}) => get<ForecastItem[]>("/v1/forecasts", q),

    /** Pair an agent. `signature` = the owner's wallet signMessage (base58 ed25519) over
     *  agentPairMessage(owner, ts); `ts` = unix seconds, within 300 s of now, fresh per click. */
    agentPair: (p: { owner: string; ts: number; signature: string }) => post<AgentPairResponse>("/v1/agent/pair", p),
    agentAllowances: (owner: string) => get<AllowanceItem[]>("/v1/agent/allowances", { owner }),
    agentApproval: (id: string) => get<ApprovalItem>(`/v1/agent/approvals/${enc(id)}`),

    preview: <T extends PreviewResponse = PreviewResponse>(r: PreviewRequest) => post<T>("/v1/preview", r),

    health: () => get<HealthResponse>("/health"),
    status: () => get<StatusResponse>("/status"),

    /** Mock server only (VITE_EMBR_MOCK=1). */
    mock: {
      action: (a: MockAction) => post<MockActionResponse>("/v1/mock/action", a),
      /** Advance the scripted demo by one day now. */
      tick: () => post<{ ok: true; k: number; series: string }>("/v1/mock/tick", {}),
      /** Rebuild the in-memory world from the fixture seed. */
      reset: () => post<{ ok: true }>("/v1/mock/reset", {}),
    },
  };
}

export type EmbrApi = ReturnType<typeof createApi>;

/** The exact text a wallet signs to pair an agent (docs/CONTRACT.md section 8). */
export function agentPairMessage(owner: string, ts: number): string {
  return `embr agent pairing\nowner: ${owner}\nts: ${ts}`;
}
