use anchor_lang::prelude::*;

#[event]
pub struct ForecastLinked {
    pub link: Pubkey,
    pub bet_vault: Pubkey,
    pub creator: Pubkey,
    pub gpu_index: Pubkey,
    pub gpu_id: [u8; 8],
    pub day: u32,
    pub strike: u32,
    pub yes_if_above: bool,
    pub market_end_ts: i64,
}

#[event]
pub struct ForecastResolved {
    pub link: Pubkey,
    pub bet_vault: Pubkey,
    pub market: Pubkey,
    pub gpu_index: Pubkey,
    pub day: u32,
    pub value: u32,
    pub strike: u32,
    pub yes_if_above: bool,
    /// 1 = YES, 2 = NO (pm-AMM numbering).
    pub outcome: u8,
    /// embr fix status: FULL=0, DEGRADED=1, DEMO=2, CARRIED=3.
    pub fix_status: u8,
    /// embr fix flags: LATE=1, CRE=2.
    pub fix_flags: u8,
    pub evidence_hash: [u8; 32],
    pub resolved_by: Pubkey,
}
