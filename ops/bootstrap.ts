// embr devnet bootstrap, idempotent: every step checks chain state first, so re-running is safe.
//
//   bun ops/bootstrap.ts            # keys, funding, tUSD, initialize, roles, faucet, GPUs, float
//   bun ops/bootstrap.ts --dry      # print what would happen, send nothing (works with no keys yet)
//   bun ops/bootstrap.ts --set-roles # also reset CRE roles to the mock values below (else only when unset)
//
// Records every public address and signature in ops/addresses.devnet.json. Never prints a secret.
// RPC: EMBR_RPC_URL, else Helius devnet from the keychain, else public devnet.
import { address, getAddressEncoder, getProgramDerivedAddress, math } from "../apps/keeper/src/deps";
import { chmodSync, existsSync } from "node:fs";
import { balance, getAccount, loadSigner, rentExempt, sendTx, tokenBalance } from "../apps/keeper/src/chain";
import { keyPath } from "../apps/keeper/src/env";
import { configPda, fetchConfig, fetchGpu, g, gpuIdBytes, gpuPda, fixedAscii, hexBytes, PROGRAM, toHex } from "../apps/keeper/src/embr";
import {
  ata,
  AuthorityType,
  createAccount,
  createAtaIdempotent,
  createMetadataV3,
  decodeMint,
  initializeMint2,
  metadataAddress,
  MINT_SIZE,
  setAuthority,
  TOKEN_PROGRAM,
  transferSol,
} from "../apps/keeper/src/spl";
import { updateBook } from "../apps/keeper/src/addresses";

const DRY = process.argv.includes("--dry");
const SET_ROLES = process.argv.includes("--set-roles");
const UNSET = "11111111111111111111111111111111";
const sol = (x: bigint) => (Number(x) / 1e9).toFixed(4);

export const METHOD_HASH = "3d79b19f89a94d2b40d6e5294d7806bb93295dc92ae669807d7d56005f5e8fbb";
export const PHOENIX = "PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY";
/** CRE (docs/CRE.md): forwarder_authority of embr under the mock forwarder, and what the simulator sends. */
export const CRE_FORWARDER_MOCK = "8VW7mk8k2rLSyp9ZsEREA1SncAQQxRHjUhhddHK2rP5K";
export const CRE_SIM_OWNER = "aa".repeat(20); // placeholder owner the simulator puts in metadata
export const CRE_SIM_NAME = "6974fe65d6"; // ASCII of sha256("embr-fix")[..10 hex]
export const FAUCET = {
  dripAmount: 10_000n * 1_000_000n, // 10_000 tUSD
  dripLamports: 20_000_000n, // 0.02 SOL
  dripPeriodSecs: 86_400,
  capTotal: 50_000_000n * 1_000_000n, // 50M tUSD
};
const FUNDING: Record<string, bigint> = { keeper: 600_000_000n, "faucet-op": 300_000_000n, "poster-standby": 50_000_000n };
const KEEPER_FLOAT = 100_000n * 1_000_000n; // 100k tUSD for market making

const step = (s: string) => console.log(`\n== ${s}`);

// ------------------------------------------------------------------------------------ 1. keys

/** The key's address; in a dry run a missing key is not created and comes back as null. */
async function ensureKey(name: string): Promise<string | null> {
  const p = keyPath(name);
  if (!existsSync(p)) {
    if (DRY) return null;
    const r = Bun.spawnSync(["solana-keygen", "new", "--no-bip39-passphrase", "--silent", "--outfile", p]);
    if (r.exitCode !== 0) throw new Error(`keygen ${name} failed`);
  }
  chmodSync(p, 0o600);
  return (await loadSigner(p)).address;
}

async function main() {
  const admin = await loadSigner(keyPath("embr-admin-devnet"));
  console.log(`admin ${admin.address}  ${sol(await balance(admin.address))} SOL${DRY ? "  (dry run)" : ""}`);

  step("1. keys + funding");
  const keys: Record<string, string> = { admin: admin.address };
  const missing = new Set<string>(); // dry run only: keys that a real run would create
  for (const n of ["keeper", "faucet-op", "poster-standby", "tusd-mint"]) {
    const a = await ensureKey(n);
    if (a) keys[n] = a;
    else missing.add(n);
  }
  if (existsSync(keyPath("cre-sim-devnet"))) keys["cre-sim"] = (await loadSigner(keyPath("cre-sim-devnet"))).address;
  else if (DRY) missing.add("cre-sim");
  else throw new Error(`key file missing: ${keyPath("cre-sim-devnet")}`);
  for (const [n, a] of Object.entries(keys)) console.log(`  ${n.padEnd(15)} ${a}`);
  for (const n of missing) console.log(`  ${n.padEnd(15)} (missing: ${n === "cre-sim" ? "a real run stops, it must exist" : "a real run creates it"})`);
  if (!DRY) updateBook((b) => Object.assign(b.keys, keys));
  for (const [n, target] of Object.entries(FUNDING)) {
    if (missing.has(n)) {
      console.log(`  ${n}: new key, would send ${sol(target)}`);
      continue;
    }
    const have = await balance(keys[n]!);
    if (have >= (target * 8n) / 10n) {
      console.log(`  ${n}: ${sol(have)} SOL (ok)`);
      continue;
    }
    const send = target - have;
    console.log(`  ${n}: ${sol(have)} SOL, sending ${sol(send)}`);
    if (!DRY) {
      const sig = await sendTx(`fund ${n}`, admin, [transferSol({ from: admin.address, to: keys[n]!, lamports: send })]);
      updateBook((b) => (b.sigs[`fund_${n}`] = sig));
    }
  }

  step("2. tUSD mint + Metaplex metadata, authority -> config PDA");
  const cfgPda = await configPda();
  if (missing.size) {
    // a dry run on a fresh machine: everything below needs these keys
    console.log(`  (dry run) stops here: ${[...missing].join(", ")} missing; a real run creates the tUSD mint, initializes, sets roles, registers GPUs and mints the float`);
    return;
  }
  const mintSigner = await loadSigner(keyPath("tusd-mint"));
  const mint = mintSigner.address;
  const meta = await metadataAddress(mint);
  let mintAcct = await getAccount(mint);
  if (!mintAcct) {
    console.log(`  creating ${mint}`);
    if (!DRY) {
      const sig = await sendTx("tUSD mint + metadata + authority", admin, [
        createAccount({ payer: admin.address, newAccount: mint, lamports: await rentExempt(MINT_SIZE), space: MINT_SIZE, owner: TOKEN_PROGRAM }),
        initializeMint2({ mint, decimals: 6, mintAuthority: admin.address, freezeAuthority: null }),
        createMetadataV3({
          metadata: meta,
          mint,
          mintAuthority: admin.address,
          payer: admin.address,
          updateAuthority: admin.address,
          name: "embr test dollar",
          symbol: "tUSD",
          uri: "",
        }),
        setAuthority({ account: mint, current: admin.address, type: AuthorityType.MintTokens, newAuthority: cfgPda }),
      ], { signers: [mintSigner] });
      updateBook((b) => (b.sigs.tusd_create = sig));
      mintAcct = await getAccount(mint);
    }
  } else {
    const mi = decodeMint(mintAcct.data);
    const metaAcct = await getAccount(meta);
    const fix = [];
    if (!metaAcct && mi.mintAuthority === admin.address) {
      fix.push(createMetadataV3({ metadata: meta, mint, mintAuthority: admin.address, payer: admin.address, updateAuthority: admin.address, name: "embr test dollar", symbol: "tUSD", uri: "" }));
    }
    if (mi.mintAuthority === admin.address) fix.push(setAuthority({ account: mint, current: admin.address, type: AuthorityType.MintTokens, newAuthority: cfgPda }));
    if (fix.length && !DRY) {
      const sig = await sendTx("tUSD finish", admin, fix);
      updateBook((b) => (b.sigs.tusd_finish = sig));
    }
    console.log(`  exists: authority ${mi.mintAuthority === cfgPda ? "config PDA" : mi.mintAuthority}, supply ${mi.supply}, metadata ${metaAcct ? "yes" : "no"}`);
  }
  if (!DRY) updateBook((b) => (b.tusd = { mint, metadata: meta, name: "embr test dollar", symbol: "tUSD", decimals: 6 }));

  step("3. initialize + set_roles + set_faucet_params");
  const [programData] = await getProgramDerivedAddress({
    programAddress: address("BPFLoaderUpgradeab1e11111111111111111111111"),
    seeds: [getAddressBytes(PROGRAM)],
  });
  let cfg = await fetchConfig();
  if (!cfg) {
    console.log("  initialize");
    if (!DRY) {
      const ix = await g.getInitializeInstructionAsync({
        admin,
        programData,
        rentPayer: admin,
        usdMint: address(mint),
        dripAmount: FAUCET.dripAmount,
        dripLamports: FAUCET.dripLamports,
        dripPeriodSecs: FAUCET.dripPeriodSecs,
        faucetCapTotal: FAUCET.capTotal,
        phoenixProgram: address(PHOENIX),
      });
      const sig = await sendTx("initialize", admin, [ix]);
      updateBook((b) => (b.sigs.initialize = sig));
      cfg = await fetchConfig();
    }
  } else console.log(`  config exists (admin ${cfg.admin}, usd ${cfg.usdMint})`);
  const [execPda] = await g.findExecPda();
  const [execUsd] = await g.findExecUsdPda();
  if (!DRY) updateBook((b) => Object.assign(b, { config: cfgPda, exec: execPda, execUsd }));

  // CRE roles: the mock values only while unset on chain (or with --set-roles). Once set (for
  // example to the production forwarder and the real workflow), a re-run keeps them as they are
  // and only fixes the faucet operators.
  const creUnset = !cfg || cfg.creForwarder === UNSET;
  const cre =
    creUnset || SET_ROLES
      ? {
          creForwarder: address(CRE_FORWARDER_MOCK),
          creTransmitter: address(keys["cre-sim"]!),
          creWorkflowOwner: hexBytes(CRE_SIM_OWNER),
          creWorkflowName: new TextEncoder().encode(CRE_SIM_NAME),
        }
      : {
          creForwarder: cfg!.creForwarder,
          creTransmitter: cfg!.creTransmitter,
          creWorkflowOwner: Uint8Array.from(cfg!.creWorkflowOwner as ArrayLike<number>),
          creWorkflowName: Uint8Array.from(cfg!.creWorkflowName as ArrayLike<number>),
        };
  const roles = { faucetOperators: [address(keys["faucet-op"]!), address(keys.keeper!)] as [any, any], ...cre };
  const rolesOk =
    cfg &&
    cfg.faucetOperators[0] === roles.faucetOperators[0] &&
    cfg.faucetOperators[1] === roles.faucetOperators[1] &&
    cfg.creForwarder === roles.creForwarder &&
    cfg.creTransmitter === roles.creTransmitter &&
    toHex(cfg.creWorkflowOwner as Uint8Array) === toHex(roles.creWorkflowOwner) &&
    toHex(cfg.creWorkflowName as Uint8Array) === toHex(roles.creWorkflowName);
  if (!rolesOk) {
    console.log(`  set_roles${creUnset || SET_ROLES ? " (CRE: mock forwarder + simulator)" : " (faucet operators; CRE roles kept)"}`);
    if (!DRY) {
      const sig = await sendTx("set_roles", admin, [await g.getSetRolesInstructionAsync({ admin, ...roles })]);
      updateBook((b) => (b.sigs.set_roles = sig));
    }
  } else console.log(`  roles ok${!creUnset && roles.creForwarder !== CRE_FORWARDER_MOCK ? " (CRE: custom forwarder, kept)" : ""}`);
  if (!DRY) {
    const name = new TextDecoder().decode(roles.creWorkflowName);
    updateBook((b) => (b.cre = {
      forwarderAuthority: roles.creForwarder,
      transmitter: roles.creTransmitter,
      workflowOwnerHex: toHex(roles.creWorkflowOwner),
      workflowNameAscii: name,
      forwarder: roles.creForwarder === CRE_FORWARDER_MOCK ? "mock" : "custom",
    }));
  }

  const faucetOk =
    cfg &&
    cfg.dripAmount === FAUCET.dripAmount &&
    cfg.dripLamports === FAUCET.dripLamports &&
    cfg.dripPeriodSecs === FAUCET.dripPeriodSecs &&
    cfg.faucetCapTotal === FAUCET.capTotal;
  if (!faucetOk) {
    console.log("  set_faucet_params");
    if (!DRY) {
      const sig = await sendTx("set_faucet_params", admin, [
        await g.getSetFaucetParamsInstructionAsync({
          admin,
          dripAmount: FAUCET.dripAmount,
          dripLamports: FAUCET.dripLamports,
          dripPeriodSecs: FAUCET.dripPeriodSecs,
          faucetCapTotal: FAUCET.capTotal,
        }),
      ]);
      updateBook((b) => (b.sigs.set_faucet_params = sig));
    }
  } else console.log("  faucet params ok");

  step("4. register GPUs");
  const firstReal = math.daysFromCivil(2026, 12, 6);
  const demoEpochDay = math.daysFromCivil(2026, 10, 1);
  const goLive = Number(process.env.EMBR_DEMO_GO_LIVE ?? Math.ceil((Date.now() / 1000 + 240) / 60) * 60);
  const gpus = [
    { id: "H100", label: "NVIDIA H100", demo: false, daySecs: 86_400, epochTs: 0, epochDay: 0, grace: 21_600, firstDay: firstReal, posters: [keys["poster-standby"]!, keys.keeper!] },
    { id: "H200", label: "NVIDIA H200", demo: false, daySecs: 86_400, epochTs: 0, epochDay: 0, grace: 21_600, firstDay: firstReal, posters: [keys["poster-standby"]!, keys.keeper!] },
    { id: "B200", label: "NVIDIA B200", demo: false, daySecs: 86_400, epochTs: 0, epochDay: 0, grace: 21_600, firstDay: firstReal, posters: [keys["poster-standby"]!, keys.keeper!] },
    { id: "dH100", label: "H100 demo clock", demo: true, daySecs: 600, epochTs: goLive, epochDay: demoEpochDay, grace: 300, firstDay: demoEpochDay, posters: [keys.keeper!, keys["poster-standby"]!] },
  ];
  for (const x of gpus) {
    if (x.demo && process.env.EMBR_SKIP_DEMO === "1") {
      console.log(`  ${x.id}: skipped (EMBR_SKIP_DEMO=1)`);
      continue;
    }
    const pda = await gpuPda(x.id);
    let gi = await fetchGpu(x.id);
    if (!gi) {
      console.log(`  register ${x.id}${x.demo ? ` (go-live ${new Date(x.epochTs * 1000).toISOString()})` : ""}`);
      if (!DRY) {
        const sig = await sendTx(`register_gpu ${x.id}`, admin, [
          await g.getRegisterGpuInstructionAsync({
            admin,
            rentPayer: admin,
            gpuId: gpuIdBytes(x.id),
            label: fixedAscii(x.label, 16),
            demo: x.demo,
            daySecs: x.daySecs,
            epochTs: BigInt(x.epochTs),
            epochDay: x.epochDay,
            graceSecs: x.grace,
            methodHash: hexBytes(METHOD_HASH),
            firstDay: x.firstDay,
            posters: x.posters.map((p) => address(p)) as [any, any],
          }),
        ]);
        updateBook((b) => (b.sigs[`register_${x.id}`] = sig));
        gi = await fetchGpu(x.id);
      }
    } else console.log(`  ${x.id} exists (next_day ${gi.nextDay}, has_first ${gi.hasFirst})`);
    if (gi && !DRY) {
      updateBook((b) => {
        b.gpus[x.id] = {
          address: pda,
          demo: !!gi!.demo,
          daySecs: gi!.daySecs,
          epochTs: Number(gi!.epochTs),
          epochDay: gi!.epochDay,
          firstDay: gi!.firstDay,
          graceSecs: gi!.graceSecs,
        };
        if (gi!.demo) b.demo.gpu = pda;
      });
    }
  }

  step("5. keeper tUSD float (mint_float)");
  const keeperUsd = ata(keys.keeper!, mint);
  const have = (await getAccount(keeperUsd)) ? await tokenBalance(keeperUsd) : 0n;
  if (have < KEEPER_FLOAT / 2n) {
    console.log(`  keeper tUSD ${have / 1_000_000n}, minting ${(KEEPER_FLOAT - have) / 1_000_000n}`);
    if (!DRY) {
      const sig = await sendTx("keeper ATA + mint_float", admin, [
        createAtaIdempotent({ payer: admin.address, owner: keys.keeper!, mint }),
        await g.getMintFloatInstructionAsync({ admin, usdMint: address(mint), to: address(keeperUsd), amount: KEEPER_FLOAT - have }),
      ]);
      updateBook((b) => (b.sigs.mint_float_keeper = sig));
    }
  } else console.log(`  keeper tUSD ${have / 1_000_000n} (ok)`);

  console.log(`\nadmin now ${sol(await balance(admin.address))} SOL. Demo listing and markets: the keeper's demo driver.`);
}

function getAddressBytes(a: string): Uint8Array {
  return getAddressEncoder().encode(address(a)) as Uint8Array;
}

await main();
process.exit(0);
