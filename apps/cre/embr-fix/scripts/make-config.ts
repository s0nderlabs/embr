// Writes the workflow config for embr (no secrets in it).
//   bun scripts/make-config.ts                      -> config.staging.json: H100, H200, B200, day = yesterday
//   bun scripts/make-config.ts --proof dH100 --evidence-date 2026-10-05 [--day N]
//        -> config.proof.json: one target, the on-chain index `dH100` at its next_day (or --day),
//           recomputing the published evidence of H100 for the given date
//   --forwarder mock|prod (default mock)
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { addresses, CHAIN_SELECTOR_DEVNET, configPda, connection, decodeGpuIndex, FILES_BASE, FORWARDERS, forwarderAuthority, gpuPda, METHOD_HASH, PROGRAM } from "./common";

const { values: a } = parseArgs({
  options: {
    forwarder: { type: "string", default: "mock" },
    proof: { type: "string" },
    "evidence-gpu": { type: "string", default: "H100" },
    "evidence-date": { type: "string" },
    day: { type: "string" },
    schedule: { type: "string", default: "0 45 0 * * *" },
  },
});
const fw = a.forwarder as keyof typeof FORWARDERS;
if (!FORWARDERS[fw]) throw new Error("--forwarder mock|prod");
const book = addresses();
const addr = (id: string) => book.gpus[id]?.address ?? gpuPda(id).toBase58();

const base = {
  schedule: a.schedule,
  chainSelector: CHAIN_SELECTOR_DEVNET,
  programId: PROGRAM.toBase58(),
  forwarderState: FORWARDERS[fw].state,
  forwarderAuthority: forwarderAuthority(fw).toBase58(),
  configPda: configPda().toBase58(),
  filesBase: FILES_BASE,
  methodHash: METHOD_HASH,
  dayOffset: -1,
  checkPrev: true,
  spotCheck: { url: "https://api.verda.com/v1/instance-types", maxBytes: 250_000 },
  computeLimit: 200_000,
};

if (a.proof) {
  if (!a["evidence-date"]) throw new Error("--evidence-date YYYY-MM-DD required with --proof");
  let day = a.day ? Number(a.day) : NaN;
  if (!a.day) {
    const info = await connection().getAccountInfo(gpuPda(a.proof), "confirmed");
    if (!info) throw new Error(`no GpuIndex for ${a.proof}`);
    const g = decodeGpuIndex(info.data);
    day = g.nextDay;
    const end = g.epochTs + (day + 1 - g.epochDay) * g.daySecs;
    console.log(`${a.proof}: next_day ${day}, that day ends ${new Date(end * 1000).toISOString()} (now ${new Date().toISOString()})`);
  }
  const cfg = {
    ...base,
    spotCheck: null,
    targets: [{ gpu: a["evidence-gpu"], onchainId: a.proof, gpuIndex: addr(a.proof), day, evidenceDate: a["evidence-date"] }],
  };
  writeFileSync(new URL("../config.proof.json", import.meta.url), JSON.stringify(cfg, null, 2) + "\n");
  console.log(`wrote config.proof.json: ${a.proof} day ${day} <- evidence ${a["evidence-date"]}/${a["evidence-gpu"]}`);
} else {
  const cfg = { ...base, targets: ["H100", "H200", "B200"].map((g) => ({ gpu: g, onchainId: g, gpuIndex: addr(g) })) };
  const name = fw === "mock" ? "config.staging.json" : "config.production.json";
  writeFileSync(new URL(`../${name}`, import.meta.url), JSON.stringify(cfg, null, 2) + "\n");
  console.log(`wrote ${name}: forwarder ${fw}, authority ${cfg.forwarderAuthority}`);
}
