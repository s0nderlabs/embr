// Keeper entry: `bun run apps/keeper/src/main.ts` (env in src/env.ts). Logs to stdout.
import { Keeper } from "./keeper";

process.on("unhandledRejection", (e) => console.log(new Date().toISOString(), "[process] unhandled:", String((e as Error)?.message ?? e).slice(0, 300)));
const k = new Keeper();
if (process.argv.includes("--once")) {
  await k.init();
  await k.tick();
  process.exit(0);
}
await k.run();
