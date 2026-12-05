// Hand-encoded System, SPL Token, Associated Token and Metaplex Token Metadata instructions
// (kit Instruction shape). Only what ops and the keeper need; layouts per each program's docs.
import { AccountRole, address, createAddressWithSeed, getProgramDerivedAddress, type Address, type Instruction } from "@solana/kit";
import { base58Decode, base58Encode, getAssociatedTokenAddress } from "@embr/phoenix";

const addressBytes = (a: string): Uint8Array => base58Decode(a);

export const SYSTEM_PROGRAM = address("11111111111111111111111111111111");
export const TOKEN_PROGRAM = address("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const ATA_PROGRAM = address("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
export const TOKEN_METADATA_PROGRAM = address("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
export const SYSVAR_RENT = address("SysvarRent111111111111111111111111111111111");
export const MINT_SIZE = 82;
export const TOKEN_ACCOUNT_SIZE = 165;

const ro = (a: string) => ({ address: address(a), role: AccountRole.READONLY });
const rw = (a: string) => ({ address: address(a), role: AccountRole.WRITABLE });
const roS = (a: string) => ({ address: address(a), role: AccountRole.READONLY_SIGNER });
const rwS = (a: string) => ({ address: address(a), role: AccountRole.WRITABLE_SIGNER });

class W {
  private b: number[] = [];
  u8(v: number) { this.b.push(v & 0xff); return this; }
  u16(v: number) { this.b.push(v & 0xff, (v >> 8) & 0xff); return this; }
  u32(v: number) { for (let i = 0; i < 4; i++) this.b.push((v >>> (8 * i)) & 0xff); return this; }
  u64(v: bigint) { for (let i = 0n; i < 8n; i++) this.b.push(Number((v >> (8n * i)) & 0xffn)); return this; }
  key(a: string) { this.b.push(...addressBytes(a)); return this; }
  raw(x: Uint8Array) { this.b.push(...x); return this; }
  /** Borsh string: u32 length + utf8. */
  str(s: string) { const e = new TextEncoder().encode(s); return this.u32(e.length).raw(e); }
  /** bincode string (System program): u64 length + utf8. */
  str64(s: string) { const e = new TextEncoder().encode(s); return this.u64(BigInt(e.length)).raw(e); }
  bytes() { return Uint8Array.from(this.b); }
}

const ix = (programAddress: Address, accounts: Instruction["accounts"], data: Uint8Array): Instruction =>
  ({ programAddress, accounts, data }) as Instruction;

// ---------------------------------------------------------------------------------- system

export function createAccount(a: { payer: string; newAccount: string; lamports: bigint; space: number; owner: string }): Instruction {
  return ix(SYSTEM_PROGRAM, [rwS(a.payer), rwS(a.newAccount)], new W().u32(0).u64(a.lamports).u64(BigInt(a.space)).key(a.owner).bytes());
}

/** CreateAccountWithSeed (3). `base` must sign; it may equal `payer`. */
export function createAccountWithSeed(a: {
  payer: string;
  newAccount: string;
  base: string;
  seed: string;
  lamports: bigint;
  space: number;
  owner: string;
}): Instruction {
  const accounts = [rwS(a.payer), rw(a.newAccount)];
  if (a.base !== a.payer) accounts.push(roS(a.base));
  const data = new W().u32(3).key(a.base).str64(a.seed).u64(a.lamports).u64(BigInt(a.space)).key(a.owner).bytes();
  return ix(SYSTEM_PROGRAM, accounts, data);
}

export async function seededAddress(base: string, seed: string, owner: string): Promise<string> {
  if (new TextEncoder().encode(seed).length > 32) throw new Error(`seed too long: ${seed}`);
  return createAddressWithSeed({ baseAddress: address(base), programAddress: address(owner), seed });
}

export function transferSol(a: { from: string; to: string; lamports: bigint }): Instruction {
  return ix(SYSTEM_PROGRAM, [rwS(a.from), rw(a.to)], new W().u32(2).u64(a.lamports).bytes());
}

// ---------------------------------------------------------------------------------- token

/** InitializeMint2 (20): no rent sysvar, freeze authority optional. */
export function initializeMint2(a: { mint: string; decimals: number; mintAuthority: string; freezeAuthority?: string | null }): Instruction {
  const w = new W().u8(20).u8(a.decimals).key(a.mintAuthority);
  if (a.freezeAuthority) w.u8(1).key(a.freezeAuthority);
  else w.u8(0);
  return ix(TOKEN_PROGRAM, [rw(a.mint)], w.bytes());
}

export const AuthorityType = { MintTokens: 0, FreezeAccount: 1, AccountOwner: 2, CloseAccount: 3 } as const;

/** SetAuthority (6). newAuthority null = remove. */
export function setAuthority(a: { account: string; current: string; type: number; newAuthority: string | null }): Instruction {
  const w = new W().u8(6).u8(a.type);
  if (a.newAuthority) w.u8(1).key(a.newAuthority);
  else w.u8(0);
  return ix(TOKEN_PROGRAM, [rw(a.account), roS(a.current)], w.bytes());
}

export const ata = (owner: string, mint: string): string => getAssociatedTokenAddress(owner, mint);

/** CreateIdempotent (1) of the Associated Token program. */
export function createAtaIdempotent(a: { payer: string; owner: string; mint: string }): Instruction {
  return ix(
    ATA_PROGRAM,
    [rwS(a.payer), rw(ata(a.owner, a.mint)), ro(a.owner), ro(a.mint), ro(SYSTEM_PROGRAM), ro(TOKEN_PROGRAM)],
    Uint8Array.of(1),
  );
}

/** Token Transfer (3). */
export function transferTokens(a: { from: string; to: string; owner: string; amount: bigint }): Instruction {
  return ix(TOKEN_PROGRAM, [rw(a.from), rw(a.to), roS(a.owner)], new W().u8(3).u64(a.amount).bytes());
}

// ---------------------------------------------------------------------------------- metaplex

export async function metadataAddress(mint: string): Promise<string> {
  const [pda] = await getProgramDerivedAddress({
    programAddress: TOKEN_METADATA_PROGRAM,
    seeds: ["metadata", addressBytes(TOKEN_METADATA_PROGRAM), addressBytes(mint)],
  });
  return pda;
}

/**
 * CreateMetadataAccountV3 (33): DataV2 {name, symbol, uri, seller_fee_basis_points u16,
 * creators None, collection None, uses None}, is_mutable, collection_details None.
 */
export function createMetadataV3(a: {
  metadata: string;
  mint: string;
  mintAuthority: string;
  payer: string;
  updateAuthority: string;
  name: string;
  symbol: string;
  uri: string;
  isMutable?: boolean;
}): Instruction {
  const data = new W()
    .u8(33)
    .str(a.name)
    .str(a.symbol)
    .str(a.uri)
    .u16(0)
    .u8(0) // creators None
    .u8(0) // collection None
    .u8(0) // uses None
    .u8(a.isMutable === false ? 0 : 1)
    .u8(0) // collection_details None
    .bytes();
  const sameAuth = a.updateAuthority === a.mintAuthority || a.updateAuthority === a.payer;
  return ix(
    TOKEN_METADATA_PROGRAM,
    [
      rw(a.metadata),
      ro(a.mint),
      roS(a.mintAuthority),
      rwS(a.payer),
      sameAuth ? roS(a.updateAuthority) : ro(a.updateAuthority),
      ro(SYSTEM_PROGRAM),
      ro(SYSVAR_RENT),
    ],
    data,
  );
}

// ---------------------------------------------------------------------------------- readers

export interface MintInfo {
  mintAuthority: string | null;
  supply: bigint;
  decimals: number;
  freezeAuthority: string | null;
}

export function decodeMint(d: Uint8Array): MintInfo {
  if (d.length < MINT_SIZE) throw new Error("not a mint");
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const opt = (off: number) => (v.getUint32(off, true) === 1 ? base58Encode(d.subarray(off + 4, off + 36)) : null);
  return { mintAuthority: opt(0), supply: v.getBigUint64(36, true), decimals: d[44]!, freezeAuthority: opt(46) };
}

export function decodeTokenAccount(d: Uint8Array): { mint: string; owner: string; amount: bigint } {
  if (d.length < TOKEN_ACCOUNT_SIZE) throw new Error("not a token account");
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  return { mint: base58Encode(d.subarray(0, 32)), owner: base58Encode(d.subarray(32, 64)), amount: v.getBigUint64(64, true) };
}
