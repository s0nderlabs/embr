// Write a fresh keypair file (solana-keygen JSON, mode 600) and print ONLY its public key.
//   bun apps/agent/scripts/keygen.ts <path>      (refuses to overwrite)
import { writeNewKeyFile } from "../src/keys";

const path = process.argv[2];
if (!path) throw new Error("usage: keygen.ts <path>");
const { address } = await writeNewKeyFile(() => path);
console.log(address);
