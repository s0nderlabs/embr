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

    /// The `side`'s count of tokens held in open Positions.
    fn in_positions_mut(&mut self, side: u8) -> &mut u64 {
        if side == SIDE_LONG {
            &mut self.long_in_positions
        } else {
            &mut self.short_in_positions
        }
    }

    /// Series bookkeeping of a Position opening with `q` of `side` and `paid_now` already sent
    /// out of the vault (stream_out and daily trades). Returns the Position's display id.
    pub fn record_open(&mut self, side: u8, q: u64, paid_now: u64) -> Result<u64> {
        let id = self.next_position_id;
        self.next_position_id = id.checked_add(1).ok_or(EmbrError::MathOverflow)?;
        self.ledger = self.ledger.checked_sub(paid_now).ok_or(EmbrError::MathOverflow)?;
        let held = self.in_positions_mut(side);
        *held = held.checked_add(q).ok_or(EmbrError::MathOverflow)?;
        Ok(id)
    }

    /// A Position of `q` of `side` closes (final claim or unstream).
    pub fn record_close(&mut self, side: u8, q: u64) -> Result<()> {
        let held = self.in_positions_mut(side);
        *held = held.checked_sub(q).ok_or(EmbrError::MathOverflow)?;
        Ok(())
    }
}

/// Binds `$signer` to the Series PDA signer seeds `[SERIES_SEED, gpu_index, month le, bump]` of
/// the series `$s` (the authority of its vault and mints), for `&[&$signer]` in a token CPI.
macro_rules! series_signer {
    ($s:expr, $signer:ident) => {
        let month = $s.month.to_le_bytes();
        let bump = [$s.bump];
        let gpu = $s.gpu_index;
        let $signer: [&[u8]; 4] = [$crate::constants::SERIES_SEED, gpu.as_ref(), month.as_ref(), bump.as_ref()];
    };
}
pub(crate) use series_signer;

fn sync_window(series: &Series) -> SyncWindow {
    SyncWindow { start_day: series.start_day, start_ts: series.start_ts, day_secs: series.day_secs }
}

fn ring_slot(gpu: &GpuIndex, d: u32) -> RingSlot {
    let f = gpu.slot(d);
    RingSlot { day: f.day, value: f.value }
}

/// Apply every ended day the ring can answer, up to `max_days` (embr_math::sync). Emits
/// FixApplied per day. Returns the number of days applied.
pub fn sync_series(series: &mut Series, series_key: Pubkey, gpu: &GpuIndex, now: i64, max_days: u8) -> Result<u8> {
    let mut st = series.math();
    let applied = embr_math::sync(
        &mut st,
        &sync_window(series),
        now,
        max_days,
        |d| ring_slot(gpu, d),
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

/// Whether the series is final once synced to `now`, without writing it (for handlers that
/// hold the series read-only). Same days as `sync_series(.., SYNC_ALL)`, no events.
pub fn is_final_after_sync(series: &Series, gpu: &GpuIndex, now: i64) -> Result<bool> {
    let mut st = series.math();
    embr_math::sync(&mut st, &sync_window(series), now, SYNC_ALL, |d| ring_slot(gpu, d), |_| {}).embr()?;
    Ok(st.k >= st.n)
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

// ---------------------------------------------------------------------------------------------
// Phoenix Legacy MarketHeader (DESIGN 8, docs/PHOENIX.md 3)
// ---------------------------------------------------------------------------------------------

/// The one reader of a Phoenix MarketHeader, used by set_markets and by every trade.
pub mod phoenix {
    use super::*;

    /// Byte offsets inside a Phoenix Legacy MarketHeader (repr(C), little endian, 8-aligned).
    const DISCRIMINANT: u64 = 8_167_313_896_524_341_111;
    const STATUS: usize = 8;
    const BASE_DECIMALS: usize = 40;
    const BASE_MINT: usize = 48;
    const BASE_VAULT: usize = 80;
    const BASE_LOT_SIZE: usize = 112;
    const QUOTE_DECIMALS: usize = 120;
    const QUOTE_MINT: usize = 128;
    const QUOTE_VAULT: usize = 160;
    const QUOTE_LOT_SIZE: usize = 192;
    const TICK_SIZE: usize = 200;
    const HEADER_LEN: usize = 576;
    const STATUS_ACTIVE: u64 = 1;

    fn read_u64(d: &[u8], o: usize) -> u64 {
        u64::from_le_bytes(d[o..o + 8].try_into().unwrap())
    }

    fn read_u32(d: &[u8], o: usize) -> u32 {
        u32::from_le_bytes(d[o..o + 4].try_into().unwrap())
    }

    fn key_at(d: &[u8], o: usize) -> &[u8] {
        &d[o..o + 32]
    }

    /// A market embr lists and trades on: a Phoenix MarketHeader, status Active, base =
    /// `base_mint`, quote = tUSD, both 6 decimals, base lot TRADE_LOT (100 lots per token),
    /// quote lot 1 atom, tick TICK per base unit ($0.01). With `vaults` (the trade path) the
    /// header must also name the base and quote vaults passed in. Together with the series pin
    /// this keeps a look-alike market from ever being listed or traded against.
    pub fn check_market(
        info: &AccountInfo,
        base_mint: &Pubkey,
        usd_mint: &Pubkey,
        vaults: Option<(&Pubkey, &Pubkey)>,
    ) -> Result<()> {
        let d = info.try_borrow_data()?;
        require!(d.len() >= HEADER_LEN, EmbrError::BadMarket);
        require!(read_u64(&d, 0) == DISCRIMINANT, EmbrError::BadMarket);
        require!(read_u64(&d, STATUS) == STATUS_ACTIVE, EmbrError::BadMarket);
        require!(key_at(&d, BASE_MINT) == base_mint.as_ref(), EmbrError::BadMarket);
        require!(key_at(&d, QUOTE_MINT) == usd_mint.as_ref(), EmbrError::BadMarket);
        require!(read_u32(&d, BASE_DECIMALS) == DECIMALS as u32, EmbrError::BadMarket);
        require!(read_u32(&d, QUOTE_DECIMALS) == DECIMALS as u32, EmbrError::BadMarket);
        require!(read_u64(&d, BASE_LOT_SIZE) == TRADE_LOT, EmbrError::BadMarket);
        require!(read_u64(&d, QUOTE_LOT_SIZE) == 1, EmbrError::BadMarket);
        require!(read_u64(&d, TICK_SIZE) == TICK as u64, EmbrError::BadMarket);
        if let Some((base_vault, quote_vault)) = vaults {
            require!(key_at(&d, BASE_VAULT) == base_vault.as_ref(), EmbrError::BadMarket);
            require!(key_at(&d, QUOTE_VAULT) == quote_vault.as_ref(), EmbrError::BadMarket);
        }
        Ok(())
    }
}
