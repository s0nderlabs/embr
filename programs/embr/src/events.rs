//! Events (docs/DESIGN.md section 6). Amounts are micro-dollars or base units.
use anchor_lang::prelude::*;

#[event]
pub struct FixPosted {
    pub gpu: Pubkey,
    pub day: u32,
    pub value: u32,
    pub status: u8,
    pub flags: u8,
    /// Values posted.
    pub n: u8,
    /// Values read fresh (n minus HELD); status comes from this count.
    pub fresh: u8,
    /// Bit i set = values[i] was HELD.
    pub held_mask: u16,
    pub evidence_hash: [u8; 32],
}

#[event]
pub struct FixCarried {
    pub gpu: Pubkey,
    pub day: u32,
    pub value: u32,
}

#[event]
pub struct SeriesListed {
    pub series: Pubkey,
    pub gpu: Pubkey,
    pub month: u32,
    pub floor: u32,
    pub cap: u32,
    pub x0: u32,
    pub band_grade: u8,
    pub n: u8,
    pub start_day: u32,
}

#[event]
pub struct MarketsSet {
    pub series: Pubkey,
    pub long_market: Pubkey,
    pub short_market: Pubkey,
}

#[event]
pub struct FixApplied {
    pub series: Pubkey,
    pub k: u8,
    pub day: u32,
    pub x: u32,
    pub c: u32,
    pub forced: bool,
}

#[event]
pub struct PairMinted {
    pub series: Pubkey,
    pub owner: Pubkey,
    pub q: u64,
    pub amount: u64,
}

#[event]
pub struct PairRedeemed {
    pub series: Pubkey,
    pub owner: Pubkey,
    pub q: u64,
    pub amount: u64,
}

#[event]
pub struct PositionOpened {
    pub series: Pubkey,
    pub position: Pubkey,
    pub owner: Pubkey,
    pub payee: Pubkey,
    pub side: u8,
    pub q: u64,
    pub paid_now: u64,
}

#[event]
pub struct Claimed {
    pub series: Pubkey,
    pub position: Pubkey,
    pub payee: Pubkey,
    pub amount: u64,
    pub owed_total: u64,
    pub k: u8,
}

#[event]
pub struct PositionClosed {
    pub series: Pubkey,
    pub position: Pubkey,
    /// CLOSE_FINAL_CLAIM=0, CLOSE_UNSTREAM=1
    pub kind: u8,
}

#[event]
pub struct Unstreamed {
    pub series: Pubkey,
    pub position: Pubkey,
    pub owner: Pubkey,
    pub q: u64,
    pub repaid: u64,
}

#[event]
pub struct SettledTokens {
    pub series: Pubkey,
    pub owner: Pubkey,
    pub side: u8,
    pub q: u64,
    pub amount: u64,
}

#[event]
pub struct IntentCreated {
    pub intent: Pubkey,
    pub owner: Pubkey,
    pub series: Pubkey,
    pub side: u8,
    pub q: u64,
    pub trigger_kind: u8,
    pub trigger_value: u32,
    pub max_price: u32,
    pub daily: bool,
    pub expiry: i64,
    pub created_day: u32,
    pub escrow: u64,
}

#[event]
pub struct IntentExecuted {
    pub intent: Pubkey,
    pub owner: Pubkey,
    pub series: Pubkey,
    pub executor: Pubkey,
    pub side: u8,
    pub daily: bool,
    /// Position opened for a daily intent, Pubkey::default otherwise.
    pub position: Pubkey,
    pub fix_day: u32,
    pub fix_value: u32,
    pub spent: u64,
    pub q: u64,
    pub refund: u64,
}

#[event]
pub struct IntentCancelled {
    pub intent: Pubkey,
    pub owner: Pubkey,
    pub series: Pubkey,
    pub refund: u64,
}

#[event]
pub struct IntentExpired {
    pub intent: Pubkey,
    pub owner: Pubkey,
    pub series: Pubkey,
    pub refund: u64,
}

#[event]
pub struct AllowanceCreated {
    pub allowance: Pubkey,
    pub owner: Pubkey,
    pub agent: Pubkey,
    pub budget: u64,
    pub cap_per_trade: u64,
    pub trades_per_day: u8,
    pub end_ts: i64,
}

#[event]
pub struct AgentTrade {
    pub allowance: Pubkey,
    pub owner: Pubkey,
    pub agent: Pubkey,
    pub series: Pubkey,
    pub side: u8,
    pub q: u64,
    pub spent: u64,
    pub daily: bool,
    /// Position opened for a daily trade, Pubkey::default otherwise.
    pub position: Pubkey,
}

#[event]
pub struct ApprovalRequested {
    pub approval: Pubkey,
    pub allowance: Pubkey,
    pub owner: Pubkey,
    pub agent: Pubkey,
    pub series: Pubkey,
    pub side: u8,
    pub q: u64,
    pub max_price: u32,
    pub daily: bool,
    pub expires_ts: i64,
}

#[event]
pub struct ApprovalExecuted {
    pub approval: Pubkey,
    pub allowance: Pubkey,
    pub owner: Pubkey,
    pub series: Pubkey,
    pub side: u8,
    pub q: u64,
    pub spent: u64,
    pub daily: bool,
    pub position: Pubkey,
}

#[event]
pub struct AllowanceRevoked {
    pub allowance: Pubkey,
    pub owner: Pubkey,
    pub agent: Pubkey,
    pub refund: u64,
}

#[event]
pub struct FaucetDripped {
    pub recipient: Pubkey,
    pub amount: u64,
    pub lamports: u64,
}

#[event]
pub struct AllowanceUpdated {
    pub allowance: Pubkey,
    pub owner: Pubkey,
    pub agent: Pubkey,
    pub added: u64,
    pub budget: u64,
    pub escrow: u64,
    pub cap_per_trade: u64,
    pub trades_per_day: u8,
    pub end_ts: i64,
}

#[event]
pub struct ApprovalClosed {
    pub approval: Pubkey,
    pub allowance: Pubkey,
}

#[event]
pub struct FaucetParamsSet {
    pub drip_amount: u64,
    pub drip_lamports: u64,
    pub drip_period_secs: u32,
    pub faucet_cap_total: u64,
}

/// One CRE delivery as received (emitted by on_report right after FixPosted). Also keeps FixReport in
/// the IDL, which `cre generate-bindings solana` needs to emit `writeReportFromFixReport`.
#[event]
pub struct CreReportReceived {
    pub gpu: Pubkey,
    pub forwarder_state: Pubkey,
    pub report: crate::instructions::index::FixReport,
}
