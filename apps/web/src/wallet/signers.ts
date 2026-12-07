/*
  Wallet -> @solana/kit TransactionSigner adapters. Same approach as apps/smoke/src/signers.ts,
  which passed on his iPhone Dec 6 with Phantom, Solflare and Privy email.

  Every wallet goes through ONE adapter (`bytesSigner`): kit hands over the compiled transaction,
  the wallet signs its wire bytes, the signed bytes come back. @embr/client's buildAndSend then
  sends them through the devnet RPC itself, so the wallet's own network setting never decides
  where the transaction goes.
*/
import {
  address,
  getTransactionDecoder,
  getTransactionEncoder,
  type Transaction,
  type TransactionModifyingSigner,
  type TransactionWithLifetime,
} from "@solana/kit";
import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";

export const CHAIN = "solana:devnet" as const;

export type SignBytes = (wire: Uint8Array) => Promise<Uint8Array>;

/** A kit TransactionModifyingSigner over any "sign these wire bytes" function. */
export function bytesSigner(addr: string, signBytes: SignBytes): TransactionModifyingSigner {
  const enc = getTransactionEncoder();
  const dec = getTransactionDecoder();
  const me = address(addr);
  return {
    address: me,
    async modifyAndSignTransactions(txs) {
      const out: never[] = [];
      for (const tx of txs) {
        const signedBytes = await signBytes(new Uint8Array(enc.encode(tx)));
        const signed = dec.decode(signedBytes);
        if (!signed.signatures[me]) throw new Error("the wallet returned the transaction without our signature");
        const lifetime = (tx as Transaction & Partial<TransactionWithLifetime>).lifetimeConstraint;
        out.push(Object.freeze({ ...signed, ...(lifetime ? { lifetimeConstraint: lifetime } : {}) }) as never);
      }
      return out;
    },
  };
}

/* ---- wallet-standard: Phantom, Solflare (extension, or the wallet's in-app browser) ---- */

export type ExtName = "Phantom" | "Solflare";

interface SignTxFeature {
  signTransaction(...inputs: { account: WalletAccount; chain?: string; transaction: Uint8Array }[]): Promise<{ signedTransaction: Uint8Array }[]>;
}
interface SignMsgFeature {
  signMessage(...inputs: { account: WalletAccount; message: Uint8Array }[]): Promise<{ signature: Uint8Array }[]>;
}
interface ConnectFeature {
  connect(input?: { silent?: boolean }): Promise<{ accounts: readonly WalletAccount[] }>;
}
interface DisconnectFeature {
  disconnect(): Promise<void>;
}
interface EventsFeature {
  on(event: "change", cb: (p: { accounts?: readonly WalletAccount[] }) => void): () => void;
}

export function findStandardWallet(name: ExtName): Wallet | null {
  return (
    getWallets()
      .get()
      .find(
        (w) =>
          w.name.toLowerCase().includes(name.toLowerCase()) &&
          "standard:connect" in w.features &&
          "solana:signTransaction" in w.features,
      ) ?? null
  );
}

/** Call back when wallets register late (extensions inject after load). */
export function onWalletsChanged(cb: () => void): () => void {
  const w = getWallets();
  const a = w.on("register", cb);
  const b = w.on("unregister", cb);
  return () => {
    a();
    b();
  };
}

export interface StandardConn {
  signer: TransactionModifyingSigner;
  /** Sign plain bytes (no prefix), for proofs such as pairing an agent. Throws if the wallet cannot. */
  signMessage: (message: Uint8Array) => Promise<Uint8Array>;
  account: WalletAccount;
  disconnect: () => Promise<void>;
  /** Called when the wallet switches or drops its account. Returns the unsubscribe. */
  onChange: (cb: (accounts: readonly WalletAccount[]) => void) => () => void;
}

/** The account embr uses out of those a wallet offers: its first Solana one. */
export function solanaAccount(accounts: readonly WalletAccount[]): WalletAccount | undefined {
  return accounts.find((a) => a.chains.some((c) => c.startsWith("solana:"))) ?? accounts[0];
}

/** `silent`: reconnect only if the wallet already trusts this site (no prompt), for a reload. */
export async function connectStandard(wallet: Wallet, silent = false): Promise<StandardConn> {
  const connect = wallet.features["standard:connect"] as ConnectFeature;
  const { accounts } = await connect.connect(silent ? { silent: true } : undefined);
  const account = solanaAccount(accounts);
  if (!account) throw new Error(`${wallet.name} returned no account`);
  const feature = wallet.features["solana:signTransaction"] as SignTxFeature;
  const signer = bytesSigner(account.address, async (wire) => {
    const [res] = await feature.signTransaction({ account, chain: CHAIN, transaction: wire });
    if (!res) throw new Error(`${wallet.name} returned nothing`);
    return res.signedTransaction;
  });
  const disc = wallet.features["standard:disconnect"] as DisconnectFeature | undefined;
  const events = wallet.features["standard:events"] as EventsFeature | undefined;
  const msg = wallet.features["solana:signMessage"] as SignMsgFeature | undefined;
  return {
    signer,
    signMessage: async (message) => {
      if (!msg) throw new Error(`${wallet.name} cannot sign messages`);
      const [res] = await msg.signMessage({ account, message });
      if (!res) throw new Error(`${wallet.name} returned nothing`);
      return res.signature;
    },
    account,
    disconnect: async () => void (await disc?.disconnect().catch(() => undefined)),
    onChange: (cb) => (events ? events.on("change", (p) => p.accounts && cb(p.accounts)) : () => {}),
  };
}

/** Universal link that opens this page inside the wallet's in-app browser (a phone with no extension). */
export function deepLink(name: ExtName, url = location.href): string {
  const u = encodeURIComponent(url);
  const ref = encodeURIComponent(location.origin);
  return name === "Phantom" ? `https://phantom.app/ul/browse/${u}?ref=${ref}` : `https://solflare.com/ul/v1/browse/${u}?ref=${ref}`;
}

export const isMobile = (): boolean => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
