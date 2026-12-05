// Workspace packages for the e2e script. ops/ has no node_modules of its own, so resolve them
// through the keeper app's workspace links (the same @solana/kit instance the client uses).
export {
  address,
  getAddressEncoder,
  getProgramDerivedAddress,
  generateKeyPairSigner,
  type Address,
  type Instruction,
  type KeyPairSigner,
  type TransactionSigner,
} from "../../apps/keeper/node_modules/@solana/kit";
export * from "../../apps/keeper/node_modules/@embr/client";
export { decodeMarket } from "../../apps/keeper/node_modules/@embr/phoenix";
