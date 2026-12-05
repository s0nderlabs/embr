// Wallet -> @solana/kit TransactionSigner adapters for the sign check.
//
// Every wallet path goes through ONE adapter (`bytesSigner`): kit hands us the compiled
// transaction, we encode it to wire bytes, the wallet signs those bytes (wallet-standard
// `solana:signTransaction`, Privy's useSignTransaction, or the dev keypair), and we decode the
// signed bytes back. It is a TransactionModifyingSigner, so a wallet that adds instructions
// (some do on mainnet) still produces a valid transaction. @embr/client's buildAndSend then
// sends the wire bytes itself through the devnet RPC, so the wallet's own network setting never
// decides where the transaction goes.
import {
  address,
  createKeyPairFromPrivateKeyBytes,
  getAddressFromPublicKey,
  getTransactionDecoder,
  getTransactionEncoder,
  partiallySignTransaction,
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
        const sig = signed.signatures[me];
        if (!sig) throw new Error("the wallet returned the transaction without our signature");
        const lifetime = (tx as Transaction & Partial<TransactionWithLifetime>).lifetimeConstraint;
        out.push(Object.freeze({ ...signed, ...(lifetime ? { lifetimeConstraint: lifetime } : {}) }) as never);
      }
      return out;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Wallet-standard (Phantom, Solflare: browser extension or the wallet's in-app browser)
// ---------------------------------------------------------------------------------------------

export type ExtName = "Phantom" | "Solflare";

interface SignTxFeature {
  signTransaction(...inputs: { account: WalletAccount; chain?: string; transaction: Uint8Array }[]): Promise<{ signedTransaction: Uint8Array }[]>;
}
interface ConnectFeature {
  connect(input?: { silent?: boolean }): Promise<{ accounts: readonly WalletAccount[] }>;
}
interface DisconnectFeature {
  disconnect(): Promise<void>;
}

export function findStandardWallet(name: ExtName): Wallet | null {
  const list = getWallets().get();
  return (
    list.find(
      (w) =>
        w.name.toLowerCase().includes(name.toLowerCase()) &&
        "standard:connect" in w.features &&
        "solana:signTransaction" in w.features,
    ) ?? null
  );
}

/** Re-render when wallets register late (extensions inject after load). */
export function onWalletsChanged(cb: () => void): () => void {
  const w = getWallets();
  const a = w.on("register", cb);
  const b = w.on("unregister", cb);
  return () => {
    a();
    b();
  };
}

export async function connectStandard(wallet: Wallet): Promise<{ signer: TransactionModifyingSigner; account: WalletAccount; disconnect: () => Promise<void> }> {
  const connect = wallet.features["standard:connect"] as ConnectFeature;
  const { accounts } = await connect.connect();
  const account = accounts.find((a) => a.chains.some((c) => c.startsWith("solana:"))) ?? accounts[0];
  if (!account) throw new Error(`${wallet.name} returned no account`);
  const feature = wallet.features["solana:signTransaction"] as SignTxFeature;
  const signer = bytesSigner(account.address, async (wire) => {
    const [res] = await feature.signTransaction({ account, chain: CHAIN, transaction: wire });
    if (!res) throw new Error(`${wallet.name} returned nothing`);
    return res.signedTransaction;
  });
  const disc = wallet.features["standard:disconnect"] as DisconnectFeature | undefined;
  return { signer, account, disconnect: async () => void (await disc?.disconnect().catch(() => undefined)) };
}

/** Universal links that open this page inside the wallet's in-app browser (phone without extension). */
export function deepLink(name: ExtName, url = location.href): string {
  const u = encodeURIComponent(url);
  const ref = encodeURIComponent(location.origin);
  return name === "Phantom" ? `https://phantom.app/ul/browse/${u}?ref=${ref}` : `https://solflare.com/ul/v1/browse/${u}?ref=${ref}`;
}

export const isMobile = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

// ---------------------------------------------------------------------------------------------
// Dev-only test keypair (never shipped: main.tsx only shows it when DEV_SIGNER is true)
// ---------------------------------------------------------------------------------------------

export const DEV_SIGNER: boolean = import.meta.env.DEV || import.meta.env.VITE_SMOKE_DEV === "1";

const DEV_SEED_KEY = "embr-smoke-dev-seed";

/**
 * A devnet-only throwaway keypair kept in localStorage, wrapped as a "wallet" that signs wire
 * bytes, so it goes through exactly the same bytesSigner adapter as Phantom, Solflare and Privy.
 */
export async function devKeypairSigner(): Promise<{ signer: TransactionModifyingSigner; address: string }> {
  let seedHex: string | null = null;
  try {
    seedHex = localStorage.getItem(DEV_SEED_KEY);
  } catch {
    seedHex = null;
  }
  let seed: Uint8Array;
  if (seedHex && /^[0-9a-f]{64}$/.test(seedHex)) {
    seed = Uint8Array.from(seedHex.match(/../g)!.map((h) => parseInt(h, 16)));
  } else {
    seed = crypto.getRandomValues(new Uint8Array(32));
    try {
      localStorage.setItem(DEV_SEED_KEY, Array.from(seed, (b) => b.toString(16).padStart(2, "0")).join(""));
    } catch {
      /* private window: the key just lives for this page */
    }
  }
  const kp = await createKeyPairFromPrivateKeyBytes(seed);
  const addr = await getAddressFromPublicKey(kp.publicKey);
  const enc = getTransactionEncoder();
  const dec = getTransactionDecoder();
  const signer = bytesSigner(addr, async (wire) => {
    const tx = dec.decode(wire);
    const signed = await partiallySignTransaction([kp], tx);
    return new Uint8Array(enc.encode(signed));
  });
  return { signer, address: addr };
}
