// One-off devnet proof on the demo clock index (dH100, 600 s days with real dates): when the
// index's next day ends, run `cre workflow simulate --broadcast` with a config that recomputes the
// published evidence of the same real date (H100) and writes it through the mock forwarder into
// embr::on_report. The keeper's demo role posts the same seed values for that day too, so the run
// starts right at the day end; if the keeper wins the day (DayNotNext), it tries the next one.
//   bun scripts/proof-demo.ts [--attempts 3] [--after 2.5]   (seconds after the day end to land the write)
import { parseArgs } from "node:util";
import { connection, decodeGpuIndex, gpuPda } from "./common";

const { values: a } = parseArgs({ options: { attempts: { type: "string", default: "3" }, after: { type: "string", default: "2.5" }, gpu: { type: "string", default: "dH100" } } });
const here = new URL("..", import.meta.url).pathname;
const creDir = new URL("../..", import.meta.url).pathname;
const dateOf = (id: number) => new Date(id * 86_400_000).toISOString().slice(0, 10);

for (let i = 0; i < Number(a.attempts); i++) {
  const info = await connection().getAccountInfo(gpuPda(a.gpu!), "confirmed");
  if (!info) throw new Error(`no GpuIndex ${a.gpu}`);
  const g = decodeGpuIndex(info.data);
  const day = g.nextDay;
  const end = g.epochTs + (day + 1 - g.epochDay) * g.daySecs;
  const date = dateOf(day);
  const mk = Bun.spawnSync(["bun", "scripts/make-config.ts", "--proof", a.gpu!, "--evidence-date", date, "--day", String(day)], { cwd: here });
  console.log(mk.stdout.toString().trim());
  const startAt = end + Number(a.after) - 6; // simulate writes ~6 s after it starts (compile + fetch)
  const waitMs = Math.max(0, startAt * 1000 - Date.now());
  console.log(`attempt ${i + 1}: day ${day} (${date}) ends ${new Date(end * 1000).toISOString()}, starting in ${(waitMs / 1000).toFixed(1)} s`);
  await new Promise((r) => setTimeout(r, waitMs));
  const p = Bun.spawnSync(["cre", "workflow", "simulate", "embr-fix", "--target", "proof-settings", "--non-interactive", "--trigger-index", "0", "--broadcast"], { cwd: creDir });
  const out = p.stdout.toString() + p.stderr.toString();
  const lines = out.split("\n").filter((l) => /USER LOG|workflow execution|txHash|explorer|Custom/.test(l));
  for (const l of lines) console.log(l.trim());
  const sig = /txHash=([1-9A-HJ-NP-Za-km-z]{60,90})/.exec(out)?.[1];
  if (p.exitCode === 0 && sig) {
    await new Promise((r) => setTimeout(r, 3000));
    const after = decodeGpuIndex((await connection().getAccountInfo(gpuPda(a.gpu!), "confirmed"))!.data);
    const s = after.slot(day);
    console.log(JSON.stringify({ proof: "ok", gpu: a.gpu, day, date, signature: sig, slot: { ...s, cre: (s.flags & 2) !== 0 } }));
    process.exit(0);
  }
  console.log(`attempt ${i + 1} did not land (exit ${p.exitCode}); ${/6005/.test(out) ? "the keeper posted first (DayNotNext)" : /6006/.test(out) ? "too early (DayNotEnded)" : "see log"}`);
  if (/6006/.test(out)) a.after = String(Number(a.after) + 2);
}
process.exit(1);
