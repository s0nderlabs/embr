import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { address } from "@solana/kit";
import {
  betVaultPda,
  decodeLink,
  EMBR_RESOLVE,
  ixDisc,
  LINK_DISCRIMINATOR,
  LINK_SIZE,
  linkIx,
  outcomeYes,
  PM_AMM,
  resolverPda,
} from "../src/forecast";

const here = import.meta.dir;
const resolveIdl = JSON.parse(readFileSync(join(here, "../idl/embr_resolve.json"), "utf8"));
const pmIdl = JSON.parse(readFileSync(join(here, "../../../programs/embr-resolve/idls/pm_amm.json"), "utf8"));
const disc = (idl: any, name: string) => idl.instructions.find((i: any) => i.name === name).discriminator;

const size = (t: any): number => {
  if (t === "u8" || t === "bool") return 1;
  if (t === "u16") return 2;
  if (t === "u32") return 4;
  if (t === "u64" || t === "i64") return 8;
  if (t === "pubkey") return 32;
  if (t.array) return size(t.array[0]) * t.array[1];
  throw new Error(`unsized ${JSON.stringify(t)}`);
};

describe("embr-resolve client", () => {
  test("program ids and discriminators match both IDLs", () => {
    expect(resolveIdl.address).toBe(EMBR_RESOLVE);
    expect(pmIdl.address).toBe(PM_AMM);
    for (const n of ["link", "resolve"]) expect([...ixDisc(n)]).toEqual(disc(resolveIdl, n));
    for (const n of ["initialize_bet_vault", "bet_commit", "launch_bet_vault", "settle_bet_vault", "claim_bet", "resolve_bet_vault"])
      expect([...ixDisc(n)]).toEqual(disc(pmIdl, n));
    expect(resolveIdl.accounts.find((a: any) => a.name === "Link").discriminator).toEqual(LINK_DISCRIMINATOR);
  });

  test("Link decoder offsets follow the IDL field order", () => {
    const fields = resolveIdl.types.find((t: any) => t.name === "Link").type.fields;
    const offsets: Record<string, number> = {};
    let o = 8;
    for (const f of fields) {
      offsets[f.name] = o;
      o += size(f.type);
    }
    expect(o).toBe(LINK_SIZE);
    // Write recognisable values at the IDL offsets and read them back through the decoder.
    const d = new Uint8Array(LINK_SIZE);
    d.set(LINK_DISCRIMINATOR, 0);
    const v = new DataView(d.buffer);
    v.setUint32(offsets.day!, 20_760, true);
    v.setUint32(offsets.strike!, 2_050_000, true);
    d[offsets.yes_if_above!] = 1;
    d[offsets.resolved!] = 1;
    d[offsets.outcome!] = 2;
    v.setUint32(offsets.fix_value!, 1_990_000, true);
    d[offsets.fix_status!] = 3;
    d.set(new TextEncoder().encode("dH100"), offsets.gpu_id!);
    const l = decodeLink(d);
    expect([l.day, l.strike, l.yesIfAbove, l.resolved, l.outcome, l.fixValue, l.fixStatus, l.gpuId]).toEqual([
      20_760, 2_050_000, true, true, 2, 1_990_000, 3, "dH100",
    ]);
  });

  test("link instruction: account order and args", async () => {
    const creator = address("Exbhf93oxME29ZxtgpVMyC9PHvTZ4dLnGi5uP5rgHer6");
    const vault = await betVaultPda(42n);
    const ix = await linkIx({
      creator,
      rentPayer: creator,
      betVault: vault,
      gpuIndex: address("CfbiaHcLXLAj84gwc3fNkQPDg5TzgXYM17wrVP14wiqT"),
      day: 20_760,
      strike: 2_050_000,
      yesIfAbove: true,
    });
    const names = disc(resolveIdl, "link") && resolveIdl.instructions.find((i: any) => i.name === "link").accounts.map((a: any) => a.name);
    expect(names).toEqual(["creator", "rent_payer", "bet_vault", "gpu_index", "resolver", "link", "system_program"]);
    expect(ix.accounts![4]!.address).toBe(await resolverPda());
    const data = ix.data!;
    expect(data.length).toBe(8 + 4 + 4 + 1);
    const v = new DataView(data.buffer, data.byteOffset);
    expect([v.getUint32(8, true), v.getUint32(12, true), data[16]]).toEqual([20_760, 2_050_000, 1]);
  });

  test("outcome rule: strict, equality is NO both ways", () => {
    expect(outcomeYes(2_010_000, 2_000_000, true)).toBe(true);
    expect(outcomeYes(2_000_000, 2_000_000, true)).toBe(false);
    expect(outcomeYes(1_990_000, 2_000_000, false)).toBe(true);
    expect(outcomeYes(2_000_000, 2_000_000, false)).toBe(false);
  });
});
