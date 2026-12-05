// Live executor: builds agent_trade / request_approval and sends them as one v0 transaction.
// Signers: the per-pairing agent key (the `agent` of the allowance) and the server gas key, which
// pays the network fee and any rent (the owner's token account if missing, a daily Position, the
// Approval). Tokens and Positions always go to the OWNER; the agent and gas keys never hold funds.
import { loadConfig } from "@embr/client/src/actions";
import type { EmbrRpc } from "@embr/client/src/decode";
import { getAgentTradeInstructionAsync, getRequestApprovalInstructionAsync } from "@embr/client/src/generated";
import { SIDE_U8 } from "@embr/client/src/math";
import { ata, mintForSide, positionPda } from "@embr/client/src/pda";
import { buildAndSend, createAtaIdempotentIx } from "@embr/client/src/tx";
import { address, type Instruction, type KeyPairSigner } from "@solana/kit";
import type { ExecApproval, ExecTrade, TradeExecutor } from "./tools";

export interface LiveExecutorOptions {
  rpc: EmbrRpc;
  gas: KeyPairSigner;
  /** The agent signer of an (owner, agent) pairing. */
  agentSigner: (owner: string, agent: string) => Promise<KeyPairSigner>;
  /** Build only (tests, dry runs): return the instructions instead of sending. */
  dryRun?: (ixs: Instruction[], x: ExecTrade | ExecApproval) => Promise<{ signature: string }>;
}

export async function buildAgentTrade(rpc: EmbrRpc, gas: KeyPairSigner, agent: KeyPairSigner, x: ExecTrade): Promise<Instruction[]> {
  const cfg = await loadConfig(rpc);
  const series = x.ctx.seriesAccount;
  const book = x.side === "long" ? x.ctx.long : x.ctx.short;
  if (!book) throw new Error(`no ${x.side} market`);
  const sideMint = mintForSide(series, x.side);
  const owner = address(x.owner);
  return [
    createAtaIdempotentIx({ payer: gas, owner, mint: sideMint }),
    createAtaIdempotentIx({ payer: gas, owner, mint: cfg.usdMint }),
    await getAgentTradeInstructionAsync({
      agent,
      rentPayer: gas,
      allowance: address(x.allowance),
      owner,
      gpuIndex: series.gpuIndex,
      series: address(String(x.ctx.seriesAddress)),
      sideMint,
      ownerTok: ata(owner, sideMint),
      ownerUsd: ata(owner, cfg.usdMint),
      position: positionPda(String(x.ctx.seriesAddress), owner, x.nonce).address,
      phoenixProgram: cfg.phoenixProgram,
      market: address(String(book.market)),
      baseVault: address(book.header.baseVault),
      quoteVault: address(book.header.quoteVault),
      side: SIDE_U8[x.side],
      q: x.q,
      maxPrice: Number(x.maxPrice),
      daily: x.daily,
      nonce: x.nonce,
    }),
  ];
}

export async function buildRequestApproval(gas: KeyPairSigner, agent: KeyPairSigner, x: ExecApproval): Promise<Instruction[]> {
  return [
    await getRequestApprovalInstructionAsync({
      agent,
      rentPayer: gas,
      allowance: address(x.allowance),
      series: address(x.series),
      nonce: x.nonce,
      side: SIDE_U8[x.side],
      q: x.q,
      maxPrice: Number(x.maxPrice),
      daily: x.daily,
      expiresTs: BigInt(x.expiresTs),
    }),
  ];
}

export function liveExecutor(o: LiveExecutorOptions): TradeExecutor {
  return {
    async send(x) {
      const agent = await o.agentSigner(x.owner, x.agent);
      if (agent.address !== x.agent) throw new Error("agent key mismatch");
      const ixs = x.kind === "trade" ? await buildAgentTrade(o.rpc, o.gas, agent, x) : await buildRequestApproval(o.gas, agent, x);
      if (o.dryRun) return o.dryRun(ixs, x);
      const r = await buildAndSend({ rpc: o.rpc, signer: o.gas }, ixs);
      return { signature: r.signature };
    },
  };
}
