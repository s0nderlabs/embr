// embr daily fix workflow (P1 prototype).
//
// Cron -> one HTTP GET of a public cloud price list -> per-GPU on-demand price by the published
// method's Verda rule (fix.ts) -> Borsh FixReport {gpu_id, day, values, evidence_hash}
// -> signed CRE report -> Solana forwarder -> receiver program `on_report`.
// A write that does not land (tx not SUCCESS, receiver REVERTED, any error) throws, so the run
// fails loudly instead of returning a success string.
//
// Every address lives in config (see scripts/setup-receiver.ts, which derives
// forwarderAuthority and the receiver PDAs and prints a ready config).
import {
  ConsensusAggregationByFields,
  CronCapability,
  type CronPayload,
  handler,
  HTTPClient,
  type HTTPSendRequester,
  identical,
  median,
  Runner,
  type Runtime,
  SolanaClient,
  solanaAccountMeta,
} from "@chainlink/cre-sdk";
import { getBase58Decoder } from "@solana/codecs-strings";
import { CreReceiver } from "./contracts/solana/ts/generated/CreReceiver";
import { dayId, extract, gpuIdBytes, hexToNums, statusLine, writeFailure } from "./fix";

export type Config = {
  schedule: string;
  chainSelector: string; // solana-devnet "16423721717087811551" (string: no JSON precision loss)
  receiverProgramId: string;
  forwarderProgramId: string;
  forwarderState: string;
  forwarderAuthority: string; // PDA ["forwarder", forwarderState, receiverProgramId] under forwarderProgramId
  receiverAccounts: string[]; // index 2+ of remainingAccounts, in on_report order (all writable flags below)
  receiverWritable: boolean[];
  gpuId: string; // up to 8 ASCII chars, zero padded
  sourceUrl: string;
  model: string; // Verda "model" field, exactly one of H100 | H200 | B200
  dayOffset: number; // -1 = yesterday (the last finished UTC day)
  computeLimit: number;
};

type Fetched = {
  micro: number; // per-GPU on-demand price, cent rounded, micro-dollars
  rows: number; // how many instance types matched
  evidence: string; // hex sha256 of the canonical evidence line
  bodyBytes: number;
};

const fetchPrice = (req: HTTPSendRequester, cfg: Config): Fetched => {
  const res = req.sendRequest({ url: cfg.sourceUrl, method: "GET" }).result();
  if (res.statusCode !== 200) throw new Error(`HTTP ${res.statusCode}`);
  return { ...extract(cfg.sourceUrl, new TextDecoder().decode(res.body), cfg.model), bodyBytes: res.body.length };
};

export const onCron = (runtime: Runtime<Config>, _p: CronPayload): string => {
  const cfg = runtime.config;

  const got = new HTTPClient()
    .sendRequest(
      runtime,
      fetchPrice,
      ConsensusAggregationByFields<Fetched>({
        micro: median,
        rows: median,
        evidence: identical,
        bodyBytes: median,
      }),
    )(cfg)
    .result();

  const day = dayId(runtime.now().getTime(), cfg.dayOffset);
  const evidenceHash = hexToNums(got.evidence);
  runtime.log(`fetched ${got.bodyBytes} bytes, ${got.rows} rows, value=${got.micro} micro-USD, day=${day}, evidence=${got.evidence}`);

  const remaining = [
    solanaAccountMeta(cfg.forwarderState, false),
    solanaAccountMeta(cfg.forwarderAuthority, false),
    ...cfg.receiverAccounts.map((a, i) => solanaAccountMeta(a, cfg.receiverWritable[i] ?? false)),
  ];

  const rx = new CreReceiver(new SolanaClient(BigInt(cfg.chainSelector)), cfg.receiverProgramId);
  const res = rx.writeReportFromFixReport(
    runtime,
    { gpuId: gpuIdBytes(cfg.gpuId), day, values: [got.micro], evidenceHash },
    remaining,
    { computeLimit: cfg.computeLimit },
  );

  runtime.log(statusLine(res));
  if (res.txSignature && res.txSignature.length > 0) {
    const sig = getBase58Decoder().decode(res.txSignature);
    runtime.log(`txHash=${sig}`);
    runtime.log(`explorer=https://explorer.solana.com/tx/${sig}?cluster=devnet`);
  }
  const failed = writeFailure(res);
  if (failed) throw new Error(`fix write failed: gpu=${cfg.gpuId} day=${day} ${failed}`);
  return `day=${day} value=${got.micro}`;
};

export const initWorkflow = (config: Config) => {
  const cron = new CronCapability();
  return [handler(cron.trigger({ schedule: config.schedule }), onCron)];
};

export async function main() {
  const runner = await Runner.newRunner<Config>();
  await runner.run(initWorkflow);
}
