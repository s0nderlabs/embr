use anchor_lang::prelude::*;

/// Seeds of the one resolver PDA. A bet vault names it as `resolver`; only this program can sign
/// for it, and it signs only inside `resolve`, with the outcome computed from embr's index.
pub const RESOLVER_SEED: &[u8] = b"pm_resolver";
/// Seeds of a Link: `["link", bet_vault]`. One question per bet vault, never changed.
pub const LINK_SEED: &[u8] = b"link";

pub const KIND_BET_VAULT: u8 = 0;

/// pm-AMM's numbering of a market's winning side.
pub const OUTCOME_OPEN: u8 = 0;
pub const OUTCOME_YES: u8 = 1;
pub const OUTCOME_NO: u8 = 2;

/// The question a pm-AMM bet vault asks of embr's index, and its answer once resolved.
#[account]
#[derive(InitSpace)]
pub struct Link {
    /// KIND_BET_VAULT (the only kind today).
    pub kind: u8,
    /// The pm-AMM bet vault.
    pub target: Pubkey,
    /// The bet vault's authority, who wrote the question.
    pub creator: Pubkey,
    pub rent_payer: Pubkey,
    /// embr GpuIndex PDA `["gpu", gpu_id]` of program embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj.
    pub gpu_index: Pubkey,
    pub gpu_id: [u8; 8],
    /// Day id on the index's own clock (days since 1970-01-01; demo indexes run 600 s days).
    pub day: u32,
    /// Micro-dollars per GPU-hour.
    pub strike: u32,
    /// true: YES iff value > strike. false: YES iff value < strike. Equal: NO either way.
    pub yes_if_above: bool,
    pub created_ts: i64,
    pub resolved: bool,
    /// OUTCOME_OPEN / OUTCOME_YES / OUTCOME_NO.
    pub outcome: u8,
    /// The embr record used (copied at resolution).
    pub fix_value: u32,
    pub fix_status: u8,
    pub fix_flags: u8,
    pub fix_evidence_hash: [u8; 32],
    pub resolved_ts: i64,
    pub resolved_by: Pubkey,
    /// The pm-AMM market resolved (bet_vault.market at resolution).
    pub market: Pubkey,
    pub bump: u8,
    pub reserved: [u8; 64],
}

/// The whole rule, in one place. Strict comparisons: a value equal to the strike is neither
/// above nor below it, so it resolves NO for both question shapes.
pub fn outcome_yes(value: u32, strike: u32, yes_if_above: bool) -> bool {
    if yes_if_above {
        value > strike
    } else {
        value < strike
    }
}
