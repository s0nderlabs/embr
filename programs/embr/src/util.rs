//! Small helpers shared by the instruction handlers. All calendar and payout math comes from
//! crates/embr-math (tested against the golden vectors); this file only adapts it to accounts.
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Burn, Mint, MintTo, Transfer};
use embr_math::{RingSlot, SeriesMath, Side, SyncWindow};

use crate::{
    constants::*,
    error::{EmbrError, MathResultExt},
    state::*,
};

// ---------------------------------------------------------------------------------------------
// Series math (DESIGN 3) on top of embr-math
// ---------------------------------------------------------------------------------------------

/// Side code (SIDE_LONG = 0, SIDE_SHORT = 1) as an embr-math Side, `BadSide` otherwise.
pub fn side_of(side: u8) -> Result<Side> {
    Side::from_u8(side).ok_or_else(|| error!(EmbrError::BadSide))
}

/// ceil(price * q / U): escrow for an intent or agent trade at `price` (the mint-cost rounding).
pub fn escrow_for(price: u32, q: u64) -> Result<u64> {
    embr_math::mint_cost(q, price).embr()
}

impl Series {
    /// The math part of this series.
    pub fn math(&self) -> SeriesMath {
        SeriesMath { n: self.n, floor: self.floor, cap: self.cap, k: self.k, s: self.s, last_x: self.last_x }
    }

    /// owed(side, q) at the current k (each side from its own numerator, rounded down).
    pub fn owed(&self, side: u8, q: u64) -> Result<u64> {
        self.math().owed(side_of(side)?, q).embr()
    }

    /// Final value of q tokens of a side (k == N, else MonthNotFinal).
    pub fn settle_value(&self, side: u8, q: u64) -> Result<u64> {
        self.math().settle(side_of(side)?, q).embr()
    }

    pub fn is_final(&self) -> bool {
        self.k >= self.n
    }

    pub fn mint_for(&self, side: u8) -> Pubkey {
        if side == SIDE_LONG {
            self.long_mint
        } else {
            self.short_mint
        }
    }

    /// Bump of the Exec scratch token account for `side`'s mint.
    pub fn exec_tok_bump(&self, side: u8) -> u8 {
        if side == SIDE_LONG {
            self.exec_long_tok_bump
        } else {
            self.exec_short_tok_bump
        }
    }
}

/// Apply every ended day the ring can answer, up to `max_days` (embr_math::sync). Emits
/// FixApplied per day. Returns the number of days applied.
pub fn sync_series(series: &mut Series, series_key: Pubkey, gpu: &GpuIndex, now: i64, max_days: u8) -> Result<u8> {
    let mut st = series.math();
    let w = SyncWindow { start_day: series.start_day, start_ts: series.start_ts, day_secs: series.day_secs };
    let applied = embr_math::sync(
        &mut st,
        &w,
        now,
        max_days,
        |d| {
            let f = gpu.slot(d);
            RingSlot { day: f.day, value: f.value }
        },
        |a| {
            emit!(crate::events::FixApplied {
                series: series_key,
                k: a.k,
                day: a.day,
                x: a.x,
                c: a.c,
                forced: a.forced,
            })
        },
    )
    .embr()?;
    series.k = st.k;
    series.s = st.s;
    series.last_x = st.last_x;
    Ok(applied)
}

// ---------------------------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------------------------

pub fn check_side(side: u8) -> Result<()> {
    side_of(side).map(|_| ())
}

/// q > 0, q <= MAX_Q, q % LOT == 0
pub fn check_q(q: u64) -> Result<()> {
    embr_math::check_q(q).embr()
}

/// check_q plus q % TRADE_LOT == 0 (amounts routed through Phoenix)
pub fn check_trade_q(q: u64) -> Result<()> {
    embr_math::check_trade_q(q).embr()
}

pub fn check_price(p: u32) -> Result<()> {
    require!(p % TICK == 0, EmbrError::ValueOffTick);
    require!(p > 0 && p <= P_MAX, EmbrError::ValueOutOfRange);
    Ok(())
}

/// A keypair mint the program is about to adopt (tUSD at initialize, Long/Short at list_series):
/// mint authority == `authority`, 6 decimals, no freeze authority, zero supply.
pub fn check_fresh_mint(mint: &Mint, authority: &Pubkey) -> Result<()> {
    require!(
        mint.mint_authority == Some(*authority).into()
            && mint.decimals == DECIMALS
            && mint.freeze_authority.is_none()
            && mint.supply == 0,
        EmbrError::BadMint
    );
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Token CPI helpers (classic SPL Token)
// ---------------------------------------------------------------------------------------------

pub fn transfer_tokens<'info>(
    token_program: &AccountInfo<'info>,
    from: &AccountInfo<'info>,
    to: &AccountInfo<'info>,
    authority: &AccountInfo<'info>,
    signer: &[&[&[u8]]],
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    token::transfer(
        CpiContext::new_with_signer(
            token_program.key(),
            Transfer { from: from.clone(), to: to.clone(), authority: authority.clone() },
            signer,
        ),
        amount,
    )
}

pub fn mint_tokens<'info>(
    token_program: &AccountInfo<'info>,
    mint: &AccountInfo<'info>,
    to: &AccountInfo<'info>,
    authority: &AccountInfo<'info>,
    signer: &[&[&[u8]]],
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    token::mint_to(
        CpiContext::new_with_signer(
            token_program.key(),
            MintTo { mint: mint.clone(), to: to.clone(), authority: authority.clone() },
            signer,
        ),
        amount,
    )
}

pub fn burn_tokens<'info>(
    token_program: &AccountInfo<'info>,
    mint: &AccountInfo<'info>,
    from: &AccountInfo<'info>,
    authority: &AccountInfo<'info>,
    signer: &[&[&[u8]]],
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    token::burn(
        CpiContext::new_with_signer(
            token_program.key(),
            Burn { mint: mint.clone(), from: from.clone(), authority: authority.clone() },
            signer,
        ),
        amount,
    )
}
