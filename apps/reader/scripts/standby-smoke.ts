// Devnet smoke test of the standby path that can never land a fix: read H100's GpuIndex, build a
// post_fix for its next day and SIMULATE it (simulateTransaction, sigVerify off; nothing is signed or
// sent, no fee). Expected while the next day is still running: DayNotEnded (6006), which the program
// only reaches after the poster check (NotPoster, 6001) and a clean decode of the arguments, so it
// proves key, accounts and encoding. After the day has ended the simulation may pass instead; it is
// still only a simulation.
//   bun scripts/standby-smoke.ts [--gpu H100]
import { parseArgs } from "node:util";
import { buildEvidence, computeDay, dayOfId, PANELS } from "@embr/sources";
import { gpuIndexAddress, loadSigner, makeRpc, postFixIx, readIndex, simulateIx } from "../src/chain";
import { loadAddresses, loadConfig, redactUrl, rpcUrl } from "../src/config";

const { values: a } = parseArgs({ options: { gpu: { type: "string", default: "H100" } } });
const cfg = loadConfig();
const url = rpcUrl();
const rpc = makeRpc(url);
const signer = await loadSigner(cfg.posterKeyPath);
const addr = await gpuIndexAddress(a.gpu!, loadAddresses(cfg.addressesPath)?.gpuIndex[a.gpu!]);
const st = await readIndex(rpc, addr);
if (!st) throw new Error(`no GpuIndex ${addr}`);
// the program's clock: day d starts at epoch_ts + (d - epoch_day) * day_secs
const dayEnd = Number(st.raw.epochTs) + (st.nextDay + 1 - st.raw.epochDay) * st.daySecs;
const ended = Math.floor(Date.now() / 1000) >= dayEnd;
console.log(JSON.stringify({ rpc: redactUrl(url), gpuIndex: addr, poster: signer.address, isPoster: st.posters.includes(signer.address), nextDay: st.nextDay, date: dayOfId(st.nextDay), dayEnded: ended, hasFirst: st.hasFirst }));
// a synthetic 5-value fix (values on TICK) just to exercise the instruction
const fix = computeDay(dayOfId(st.nextDay), PANELS.H100, {}).fix;
const ev = buildEvidence("H100", fix);
const ix = postFixIx(signer, addr, { day_id: st.nextDay, values: [4_500_000, 4_590_000, 2_990_000, 3_840_000, 5_560_000], held_mask: 0, evidence_hash: ev.evidence_hash });
const sim = await simulateIx(rpc, signer, ix);
if (sim.ok) {
  console.log(`simulation passed (${sim.unitsConsumed} CU)${ended ? ": the next day has ended, so post_fix would be accepted" : ": UNEXPECTED, the day has not ended"}; nothing was sent`);
} else {
  const e = sim.error!;
  const code = e.programCode !== undefined ? String(e.programCode) : "?";
  console.log(`rejected in simulation: ${e.code} custom ${code} ${code === "6006" ? "(DayNotEnded, as expected)" : ""}`);
  if (e.detail) console.log(`detail: ${e.detail}`);
  for (const l of sim.logs.filter((x) => /Error|failed|consumed/.test(x))) console.log(`log: ${l}`);
}
