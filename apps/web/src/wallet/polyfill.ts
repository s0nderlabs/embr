/*
  Privy's Solana message signing reaches for Node's `Buffer`, which a browser does not have. Without
  it the call throws inside Privy and its promise never settles: "Connect an agent" hung on
  "Waiting for your wallet" with a Google or email login (found in the Dec 7 devnet test; signing a
  transaction does not take that path, which is why locks worked). This file must be the FIRST
  import of the module that loads Privy, so the global is there before Privy's own code runs.
*/
import { Buffer } from "buffer";

const g = globalThis as { Buffer?: typeof Buffer };
g.Buffer ??= Buffer;
