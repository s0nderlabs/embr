// Small MCP client: connect to an embr connector URL over Streamable HTTP, list the tools and call
// some of them, printing every result.
//
//   bun apps/agent/scripts/mcp-call.ts <mcpUrl> [tool[:jsonArgs] ...]
//   default calls: get_price {gpu:"dH100"}, get_markets {gpu:"dH100"}, my_pocket, list_positions
// The connector URL embeds a secret token: it is never printed (shown as /mcp/***).
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const [url, ...calls] = process.argv.slice(2);
if (!url) {
  console.error("usage: bun apps/agent/scripts/mcp-call.ts <mcpUrl> [tool[:jsonArgs] ...]");
  process.exit(2);
}
const safe = url.replace(/\/mcp\/[A-Za-z0-9_-]+/, "/mcp/***").replace(/token=[^&]+/, "token=***");
const plan = (calls.length ? calls : ['get_price:{"gpu":"dH100"}', 'get_markets:{"gpu":"dH100"}', "my_pocket", "list_positions"]).map((c) => {
  const i = c.indexOf(":");
  return i < 0 ? { name: c, args: {} } : { name: c.slice(0, i), args: JSON.parse(c.slice(i + 1)) as Record<string, unknown> };
});

const client = new Client({ name: "embr-mcp-call", version: "0.1.0" });
await client.connect(new StreamableHTTPClientTransport(new URL(url)));
const info = client.getServerVersion();
console.log(`connected to ${safe}: ${info?.name} ${info?.version}`);
const tools = await client.listTools();
console.log(`tools: ${tools.tools.map((t) => t.name).join(", ")}`);
for (const c of plan) {
  const r = await client.callTool({ name: c.name, arguments: c.args });
  const text = (r.content as { type: string; text?: string }[]).map((x) => x.text ?? "").join("\n");
  console.log(`\n=== ${c.name} ${JSON.stringify(c.args)}${r.isError ? " (isError)" : ""}\n${text}`);
}
await client.close();
