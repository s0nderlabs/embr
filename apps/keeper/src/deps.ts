// Re-exports for the ops/ scripts: ops/ is not a workspace package, so bare imports resolve here.
export { address, getAddressEncoder, getProgramDerivedAddress, type Address, type KeyPairSigner } from "@solana/kit";
export { math } from "@embr/client";
export * as phx from "@embr/phoenix";
