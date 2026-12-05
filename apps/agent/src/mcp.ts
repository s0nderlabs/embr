// The MCP server of one pairing (owner + agent key): five tools, plain JSON results.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { GPU_IDS, getMarkets, getPrice, listPositions, myPocket, trade, type ToolContext } from "./tools";

export const SERVER_INFO = { name: "embr", version: "0.1.0" };

export const INSTRUCTIONS = [
  "embr is a market for AI compute prices on Solana devnet: an open daily price for renting a GPU-hour (H100, H200, B200) and fully backed monthly contracts on it.",
  "Long locks a cost (pays the month's average daily price), Short locks an income (pays the cap minus it). No leverage, no liquidations.",
  "You act inside the owner's pocket: a budget, a cap per trade, a number of trades per day and an end date, all enforced on-chain.",
  "Within the caps trade() buys on its own; above them it asks the owner and returns an approve link. Bought tokens and positions always go to the owner.",
  "Amounts: GPU-hours (0.01 steps) and US dollars per GPU-hour (tUSD, a devnet test dollar). Nothing here is financial advice or a promise of returns; the demo index dH100 runs 600-second days.",
].join(" ");

const text = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x), 2);

function result(v: { ok: boolean } & Record<string, unknown>) {
  return { content: [{ type: "text" as const, text: text(v) }], ...(v.ok ? {} : { isError: true }) };
}

async function guarded(f: () => Promise<{ ok: boolean } & Record<string, unknown>>) {
  try {
    return result(await f());
  } catch (e) {
    return result({ ok: false, error: "Internal", message: e instanceof Error ? e.message : String(e) });
  }
}

const gpuArg = z.enum(GPU_IDS).describe("GPU index: H100, H200, B200 (real daily prices) or dH100 (demo clock, 600-second days)");

export function createAgentMcpServer(ctx: ToolContext): McpServer {
  const server = new McpServer(SERVER_INFO, { instructions: INSTRUCTIONS });

  server.registerTool(
    "get_price",
    {
      title: "GPU-hour price",
      description: "Today's posted embr price for a GPU (dollars per GPU-hour, with who posted it and the evidence file) plus a summary of recent days.",
      inputSchema: { gpu: gpuArg },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ gpu }) => guarded(() => getPrice(ctx, gpu)),
  );

  server.registerTool(
    "get_markets",
    {
      title: "Monthly markets",
      description:
        "The open monthly series for a GPU: floor and cap, days applied, Long fair value, the Phoenix book top for Long and Short, and what buying 1 GPU-hour costs now with its worst and best case. Use the series address with trade().",
      inputSchema: { gpu: gpuArg },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ gpu }) => guarded(() => getMarkets(ctx, gpu)),
  );

  server.registerTool(
    "my_pocket",
    {
      title: "My pocket",
      description: "The owner's pocket for this agent, read from the chain: budget, spent, left, cap per trade, trades per day and today, end time, pending approvals.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => guarded(() => myPocket(ctx)),
  );

  server.registerTool(
    "trade",
    {
      title: "Buy Long or Short",
      description:
        "Buy q GPU-hours of Long or Short in a series for the owner, paying at most max_price per GPU-hour from the pocket. Within the pocket's cap and daily count it executes on-chain and returns the signature; above them it files an approval request and returns the approve link for the owner. Refuses (nothing sent) when the pocket has ended, has too little left, the month is over or the book cannot fill.",
      inputSchema: {
        series: z.string().describe("Series address from get_markets"),
        side: z.enum(["long", "short"]).describe("long = lock a cost, short = lock an income"),
        q: z.union([z.string(), z.number()]).describe("GPU-hours to buy, a multiple of 0.01, e.g. 1 or 0.25"),
        max_price: z
          .union([z.string(), z.number()])
          .optional()
          .describe("Most to pay per GPU-hour in dollars, a multiple of 0.01, e.g. 4.10. Default: the price that fills now plus 1%"),
        daily: z.boolean().describe("true = open a daily position paid out every day; false = deliver the tokens to the owner's wallet"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (a) => guarded(() => trade(ctx, a as never)),
  );

  server.registerTool(
    "list_positions",
    {
      title: "Positions",
      description: "The owner's daily positions (open ones in full) and Long / Short tokens held, with what each has paid and is owed so far.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => guarded(() => listPositions(ctx)),
  );

  return server;
}
