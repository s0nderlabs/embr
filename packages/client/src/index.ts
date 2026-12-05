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
