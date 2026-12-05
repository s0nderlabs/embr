//! Account layouts (docs/DESIGN.md section 4). Every account ends with `reserved: [u8; 64]`.
//! Sizes: on-chain size = 8 (discriminator) + `T::INIT_SPACE`.
use anchor_lang::prelude::*;

use crate::constants::*;

/// Global settings. Seeds: `["config"]`.
#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    /// tUSD mint (keypair mint, mint authority = this Config PDA).
    pub usd_mint: Pubkey,
    pub faucet_operators: [Pubkey; 2],
    /// Chainlink CRE forwarder authority allowed to call on_report: the PDA
    /// `["forwarder", forwarder_state, embr program id]` of the forwarder program, so it pins
    /// forwarder program, forwarder state and receiver at once (docs/CRE.md section 2).
    pub cre_forwarder: Pubkey,
    /// While the mock forwarder (no DON signatures) is in use: the key that must sign every
    /// transaction carrying an on_report. Default = no pin (Keystone forwarder).
    pub cre_transmitter: Pubkey,
    pub cre_workflow_owner: [u8; 20],
    pub cre_workflow_name: [u8; 10],
    pub drip_amount: u64,
    pub drip_lamports: u64,
    pub drip_period_secs: u32,
    pub faucet_cap_total: u64,
    /// tUSD minted so far by faucet and mint_float (both count against faucet_cap_total).
    pub faucet_dripped: u64,
    pub phoenix_program: Pubkey,
    pub bump: u8,
    pub reserved: [u8; 64],
}

/// One day in the ring of a GpuIndex. Zero-copy (repr C, 56 bytes, no implicit padding).
#[zero_copy]
#[derive(Default, Debug, PartialEq, Eq)]
pub struct Fix {
    pub posted_ts: i64,
    pub day: u32,
    pub value: u32,
    pub evidence_hash: [u8; 32],
    /// FIX_FULL=0, FIX_DEGRADED=1, FIX_DEMO=2, FIX_CARRIED=3
    pub status: u8,
    /// bits: FLAG_LATE=1, FLAG_CRE=2
    pub flags: u8,
    /// Number of values posted (0 for CARRIED).
    pub n: u8,
    /// Values that were freshly read (n minus the HELD ones); status comes from this count.
    pub fresh: u8,
    pub pad: [u8; 4],
}

/// Daily price index for one GPU. Seeds: `["gpu", gpu_id]`.
///
/// Zero-copy (AccountLoader): the 96-day ring is too large to Borsh-deserialize on the SBF
/// stack. Fields are ordered for repr(C) alignment with no implicit padding; booleans are u8
/// (0 or 1). On-chain size = 8 + GPU_INDEX_SPACE = 5608 bytes (under the 10 KB CPI-init limit).
#[account(zero_copy)]
pub struct GpuIndex {
    pub epoch_ts: i64,
    /// [0] = standby keeper, [1] = second standby. CRE writes arrive via on_report.
    pub posters: [Pubkey; 2],
    pub method_hash: [u8; 32],
    pub gpu_id: [u8; 8],
    pub label: [u8; 16],
    pub day_secs: u32,
    pub epoch_day: u32,
    pub grace_secs: u32,
    pub first_day: u32,
    pub first_value: u32,
    pub next_day: u32,
    pub last_value: u32,
    /// bool as u8
    pub demo: u8,
    /// bool as u8
    pub has_first: u8,
    pub bump: u8,
    pub pad: [u8; 1],
    pub ring: [Fix; RING],
    pub reserved: [u8; 64],
}

pub const GPU_INDEX_SPACE: usize = core::mem::size_of::<GpuIndex>();
const _: () = assert!(core::mem::size_of::<Fix>() == 56);
const _: () = assert!(GPU_INDEX_SPACE == 5600);
const _: () = assert!(8 + GPU_INDEX_SPACE <= 10_240);

impl GpuIndex {
    /// This index's clock (DESIGN 2).
    pub fn clock(&self) -> embr_math::Clock {
        embr_math::Clock { epoch_ts: self.epoch_ts, epoch_day: self.epoch_day, day_secs: self.day_secs }
    }

    pub fn slot(&self, d: u32) -> &Fix {
        &self.ring[d as usize % RING]
    }

    /// The newest written record, if any.
    pub fn newest(&self) -> Option<&Fix> {
        if self.has_first == 0 {
            return None;
        }
        Some(self.slot(self.next_day - 1))
    }
}

/// One GPU-month market. Seeds: `["series", gpu_index, month u32 le]`.
#[account]
#[derive(InitSpace)]
pub struct Series {
    pub gpu_index: Pubkey,
    pub long_mint: Pubkey,
    pub short_mint: Pubkey,
    /// `["vault", series]` tUSD token account, authority = this Series PDA.
    pub vault: Pubkey,
    /// Phoenix markets (Pubkey::default until set_markets).
    pub long_market: Pubkey,
    pub short_market: Pubkey,
    /// m = year * 12 + (month - 1)
    pub month: u32,
    pub start_day: u32,
    /// Days in the month.
    pub n: u8,
    pub start_ts: i64,
    pub day_secs: u32,
    pub floor: u32,
    pub cap: u32,
    pub x0: u32,
    /// BAND_RULE=0, BAND_STALE=1, BAND_SEEDED=2
    pub band_grade: u8,
    pub method_hash: [u8; 32],
    /// Days applied (0..=n).
    pub k: u8,
    /// Sum of clamped daily values.
    pub s: u64,
    pub last_x: u32,
    /// tUSD the vault holds for this series (accounting mirror of the vault balance).
    pub ledger: u64,
    pub next_position_id: u64,
    pub long_in_positions: u64,
    pub short_in_positions: u64,
    pub bump: u8,
    pub vault_bump: u8,
    /// Bumps of the Exec scratch accounts `["exec_tok", long_mint]` / `["exec_tok", short_mint]`.
    pub exec_long_tok_bump: u8,
    pub exec_short_tok_bump: u8,
    pub reserved: [u8; 64],
}

/// A daily-paid stream of one side. Seeds: `["pos", series, owner, nonce u64 le]`.
#[account]
#[derive(InitSpace)]
pub struct Position {
    pub series: Pubkey,
    pub owner: Pubkey,
    /// Wallet that receives payouts (any tUSD token account owned by it).
    pub payee: Pubkey,
    pub rent_payer: Pubkey,
    /// Display id (Series.next_position_id at open).
    pub id: u64,
    pub nonce: u64,
    /// SIDE_LONG=0, SIDE_SHORT=1
    pub side: u8,
    pub daily: bool,
    pub closed: bool,
    pub opened_k: u8,
    pub q: u64,
    /// tUSD paid out so far (micro-dollars).
    pub paid: u64,
    pub bump: u8,
    pub reserved: [u8; 64],
}

/// Program trading authority for Phoenix CPI. Seeds: `["exec"]`.
/// Owns `exec_usd` (`["exec_usd"]`) and per-mint scratch accounts `["exec_tok", mint]`.
#[account]
#[derive(InitSpace)]
pub struct Exec {
    pub bump: u8,
    pub exec_usd_bump: u8,
    pub reserved: [u8; 64],
}

/// "If..." trigger order with escrow in exec_usd. Seeds: `["intent", owner, nonce u64 le]`.
#[account]
#[derive(InitSpace)]
pub struct Intent {
    pub owner: Pubkey,
    pub series: Pubkey,
    pub rent_payer: Pubkey,
    pub nonce: u64,
    /// Nonce of the Position opened on execution when `daily`.
    pub position_nonce: u64,
    pub side: u8,
    pub q: u64,
    /// TRIGGER_ABOVE=0, TRIGGER_BELOW=1
    pub trigger_kind: u8,
    pub trigger_value: u32,
    pub max_price: u32,
    pub daily: bool,
    pub expiry: i64,
    pub created_day: u32,
    /// tUSD held for this intent in exec_usd.
    pub escrow: u64,
    pub bump: u8,
    pub reserved: [u8; 64],
}

/// Budget an owner gives to an AI agent. Seeds: `["agent", owner, agent]`.
#[account]
#[derive(InitSpace)]
pub struct AgentAllowance {
    pub owner: Pubkey,
    pub agent: Pubkey,
    pub rent_payer: Pubkey,
    pub budget: u64,
    pub spent: u64,
    /// Unspent budget, held in exec_usd.
    pub escrow: u64,
    pub cap_per_trade: u64,
    pub trades_per_day: u8,
    pub trades_today: u8,
    /// Start of the current UTC day window for trades_today.
    pub day_start_ts: i64,
    pub end_ts: i64,
    pub created_ts: i64,
    pub bump: u8,
    pub reserved: [u8; 64],
}

/// Above-cap trade the agent asks the owner to approve. Pending while it exists: approve_trade
/// closes it on execution, close_approval after it expires. Seeds: `["approval", allowance, nonce u64 le]`.
#[account]
#[derive(InitSpace)]
pub struct Approval {
    pub allowance: Pubkey,
    pub series: Pubkey,
    /// Paid the rent (the agent's rent payer); refunded on close.
    pub rent_payer: Pubkey,
    /// Seeds this approval; also the Position nonce when `daily`.
    pub nonce: u64,
    pub side: u8,
    pub q: u64,
    pub max_price: u32,
    pub daily: bool,
    pub expires_ts: i64,
    pub bump: u8,
    pub reserved: [u8; 64],
}

/// Per-recipient faucet cooldown. Seeds: `["drip", recipient]`.
#[account]
#[derive(InitSpace)]
pub struct FaucetUser {
    pub next_drip_ts: i64,
    pub total: u64,
    pub bump: u8,
    pub reserved: [u8; 64],
}
