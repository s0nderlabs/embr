// @embr/client: typed client for the embr program and API.
// Flat re-exports for everything except the series math, which is a namespace (`math.owed(...)`)
// so its names (Side, FixStatus codes, U/TICK...) never clash with types.ts or constants.ts.
// The protocol constants (U, LOT, TRADE_LOT, TICK, GRID, ...) are also flat via constants.ts.
export * from "./types";
export * from "./constants";
export * from "./api";
export * from "./sse";
export * from "./format";
export * from "./registry";
export * as math from "./math";
// Chain side (lane B): PDAs, decoders, RPC config, transaction builder, actions, previews.
export * from "./pda";
export * from "./decode";
export * from "./config";
export * from "./tx";
export * from "./previews";
export * from "./actions";
export * from "./intents";
// The Codama client of the IDL, as a namespace (instruction builders, codecs, error constants).
export * as generated from "./generated";
