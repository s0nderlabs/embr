//! Units, limits, seeds and enum codes. Mirrors docs/DESIGN.md sections 1, 4 and 8.
use anchor_lang::prelude::*;

// ---- Units (DESIGN 1) ----

/// Base units per token and micro-dollars per dollar. tUSD, Long and Short all have 6 decimals.
#[constant]
pub const U: u64 = 1_000_000;
/// Token decimals of tUSD, Long and Short.
#[constant]
pub const DECIMALS: u8 = 6;
/// Minimum step of any token amount the program moves (0.0001 token).
#[constant]
pub const LOT: u64 = 100;
/// One Phoenix base lot (0.01 token). Every amount routed through Phoenix is a multiple of this.
#[constant]
pub const TRADE_LOT: u64 = 10_000;
/// $0.01. Index values and prices sit on TICK.
#[constant]
pub const TICK: u32 = 10_000;
/// $0.05. Floor and cap sit on GRID.
#[constant]
pub const GRID: u32 = 50_000;
/// Lowest allowed index value ($0.10 per GPU-hour).
#[constant]
pub const P_MIN: u32 = 100_000;
/// Highest allowed index value ($1,000 per GPU-hour).
#[constant]
pub const P_MAX: u32 = 1_000_000_000;
/// Max base units per instruction (1M tokens).
#[constant]
pub const MAX_Q: u64 = 1_000_000_000_000u64;
/// Days of history kept in each GpuIndex (not an IDL constant: usize). 96 so the oldest band
/// anchor of the current month (up to 31 + 31 + 5 = 67 days back) is always still in the ring.
pub const RING: usize = 96;
/// Max cloud values in one posted fix (not an IDL constant: usize).
pub const MAX_VALUES: usize = 16;

// The program's copies must equal embr-math's (the program checks some values with its own,
// embr-math checks others with its): a one-sided edit fails to compile.
const _: () = assert!(
    U == embr_math::U
        && LOT == embr_math::LOT
        && TRADE_LOT == embr_math::TRADE_LOT
        && TICK == embr_math::TICK
        && GRID == embr_math::GRID
        && P_MIN == embr_math::P_MIN
        && P_MAX == embr_math::P_MAX
        && MAX_Q == embr_math::MAX_Q
        && RING == embr_math::RING as usize
        && MAX_VALUES == embr_math::MAX_VALUES
);
/// Seconds in a UTC day (agent trades-per-day window, real index clock).
pub const SECS_PER_DAY: i64 = 86_400;
/// Days `sync` may apply inside another instruction (a month has at most 31).
pub const SYNC_ALL: u8 = 31;

/// Daily Position nonce spaces (DESIGN 4, "Position nonces"). `["pos", series, owner, nonce]`
/// is one address space per owner, so nonces an agent picks are kept apart from the owner's:
/// an intent's position_nonce has the top bit clear, an agent_trade nonce has the top two bits
/// `10`, a daily approval nonce `11`. Not IDL constants (the interface is unchanged).
pub const AGENT_NONCE_BIT: u64 = 1 << 63;
pub const APPROVAL_NONCE_BIT: u64 = 1 << 62;
const NONCE_SPACE_MASK: u64 = AGENT_NONCE_BIT | APPROVAL_NONCE_BIT;
/// Top two bits of an agent_trade nonce.
pub const AGENT_TRADE_NONCES: u64 = AGENT_NONCE_BIT;
/// Top two bits of a daily approval nonce.
pub const APPROVAL_NONCES: u64 = AGENT_NONCE_BIT | APPROVAL_NONCE_BIT;

/// Top two bits of a Position nonce (compare with AGENT_TRADE_NONCES / APPROVAL_NONCES).
pub const fn nonce_space(nonce: u64) -> u64 {
    nonce & NONCE_SPACE_MASK
}

// ---- PDA seeds (DESIGN 4) ----

#[constant]
pub const CONFIG_SEED: &[u8] = b"config";
#[constant]
pub const GPU_SEED: &[u8] = b"gpu";
#[constant]
pub const SERIES_SEED: &[u8] = b"series";
#[constant]
pub const VAULT_SEED: &[u8] = b"vault";
#[constant]
pub const POSITION_SEED: &[u8] = b"pos";
#[constant]
pub const EXEC_SEED: &[u8] = b"exec";
#[constant]
pub const EXEC_USD_SEED: &[u8] = b"exec_usd";
#[constant]
pub const EXEC_TOK_SEED: &[u8] = b"exec_tok";
#[constant]
pub const INTENT_SEED: &[u8] = b"intent";
#[constant]
pub const AGENT_SEED: &[u8] = b"agent";
#[constant]
pub const APPROVAL_SEED: &[u8] = b"approval";
#[constant]
pub const DRIP_SEED: &[u8] = b"drip";

// ---- Enum codes (stored as u8) ----

/// Fix.status
pub const FIX_FULL: u8 = 0;
pub const FIX_DEGRADED: u8 = 1;
pub const FIX_DEMO: u8 = 2;
pub const FIX_CARRIED: u8 = 3;

/// Fix.flags bits
pub const FLAG_LATE: u8 = 1;
pub const FLAG_CRE: u8 = 2;

/// Position / Intent / trade side
pub const SIDE_LONG: u8 = 0;
pub const SIDE_SHORT: u8 = 1;

/// Intent.trigger_kind
pub const TRIGGER_ABOVE: u8 = 0;
pub const TRIGGER_BELOW: u8 = 1;

/// Series.band_grade
pub const BAND_RULE: u8 = 0;
pub const BAND_STALE: u8 = 1;
pub const BAND_SEEDED: u8 = 2;

/// PositionClosed.kind
pub const CLOSE_FINAL_CLAIM: u8 = 0;
pub const CLOSE_UNSTREAM: u8 = 1;

// ---- Phoenix (DESIGN 8) ----

/// Phoenix Legacy (v1) program id, same on devnet and mainnet. initialize requires
/// Config.phoenix_program to equal it, so the account constraints (config.phoenix_program) and
/// the Swap CPI (this constant) always name the same program.
pub const PHOENIX_PROGRAM_ID: Pubkey = pubkey!("PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY");
/// Phoenix log authority: static PDA ["log"] of the Phoenix program.
pub const PHOENIX_LOG_AUTHORITY: Pubkey = pubkey!("7aDTsspkQNGKmrexAN7FLx9oxU3iPczSSvHNggyuqYkR");
