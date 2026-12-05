//! Band, series state, payouts and the sync loop (DESIGN section 3).

use crate::{to_u32, to_u64, MathError, Result, Side, GRID, LOT, MAX_Q, TRADE_LOT, U};

/// Floor and cap of one month, both on GRID.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Band {
    pub floor: u32,
    pub cap: u32,
}

/// Band from the sum of the five anchor values:
/// `F = (sum5 / 500_000) * 50_000` (0.5x the mean, down to GRID),
/// `C = ((sum5 + 124_999) / 125_000) * 50_000` (2x the mean, up to GRID).
/// `BadBand` unless `GRID <= F < C`; then `MathOverflow` if C does not fit a u32.
#[allow(clippy::manual_div_ceil)] // kept literally as written in DESIGN.md
pub fn band_from_sum5(sum5: u64) -> Result<Band> {
    let s = sum5 as u128;
    let f = (s / 500_000) * 50_000;
    let c = ((s + 124_999) / 125_000) * 50_000;
    if f < GRID as u128 || f >= c {
        return Err(MathError::BadBand);
    }
    Ok(Band { floor: to_u32(f)?, cap: to_u32(c)? })
}

/// sum5 of a SEEDED listing: five times the index's first value.
pub const fn sum5_seeded(first_value: u32) -> u64 {
    5 * first_value as u64
}

/// `min(max(x, floor), cap)`.
pub fn clamp(x: u32, floor: u32, cap: u32) -> u32 {
    x.max(floor).min(cap)
}

/// What a pair of `q` costs: `ceil(q * C / U)`.
pub fn mint_cost(q: u64, cap: u32) -> Result<u64> {
    let num = q as u128 * cap as u128;
    to_u64(num.div_ceil(U as u128))
}

/// What a pair of `q` returns: `floor(q * C / U)`.
pub fn redeem_value(q: u64, cap: u32) -> Result<u64> {
    to_u64(q as u128 * cap as u128 / U as u128)
}

/// Amount checks of every instruction that moves tokens: nonzero, at most MAX_Q, a LOT multiple.
pub fn check_q(q: u64) -> Result<()> {
    if q == 0 {
        return Err(MathError::ZeroAmount);
    }
    if q > MAX_Q {
        return Err(MathError::AmountTooLarge);
    }
    if q % LOT != 0 {
        return Err(MathError::NotLot);
    }
    Ok(())
}

/// `check_q` plus a TRADE_LOT multiple (anything that goes through Phoenix).
pub fn check_trade_q(q: u64) -> Result<()> {
    check_q(q)?;
    if q % TRADE_LOT != 0 {
        return Err(MathError::NotTradeLot);
    }
    Ok(())
}

/// The math part of a Series account: `n` days, band, `k` days applied, `s` = sum of clamped
/// values, `last_x` = the last raw value applied (x0 at listing).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SeriesMath {
    pub n: u8,
    pub floor: u32,
    pub cap: u32,
    pub k: u8,
    pub s: u64,
    pub last_x: u32,
}

impl SeriesMath {
    /// A fresh month: k = 0, s = 0, last_x = x0. `BadDate` unless 1 <= n <= 31; `BadBand` unless
    /// GRID <= floor < cap.
    pub fn new(n: u8, floor: u32, cap: u32, x0: u32) -> Result<Self> {
        if n == 0 || n > 31 {
            return Err(MathError::BadDate);
        }
        if floor < GRID || floor >= cap {
            return Err(MathError::BadBand);
        }
        Ok(SeriesMath { n, floor, cap, k: 0, s: 0, last_x: x0 })
    }

    pub fn is_final(&self) -> bool {
        self.k >= self.n
    }

    pub fn clamp(&self, x: u32) -> u32 {
        clamp(x, self.floor, self.cap)
    }

    /// Apply one day: `c = clamp(x, F, C); S += c; k += 1; last_x = x`. Returns c.
    /// `MonthFinal` if all N days are applied.
    pub fn apply(&mut self, x: u32) -> Result<u32> {
        if self.k >= self.n {
            return Err(MathError::MonthFinal);
        }
        let c = self.clamp(x);
        self.s = self.s.checked_add(c as u64).ok_or(MathError::MathOverflow)?;
        self.k += 1;
        self.last_x = x;
        Ok(c)
    }

    fn days_left(&self) -> Result<u128> {
        self.n.checked_sub(self.k).map(|v| v as u128).ok_or(MathError::MathOverflow)
    }

    fn den(&self) -> Result<u128> {
        let d = self.n as u128 * U as u128;
        if d == 0 {
            return Err(MathError::MathOverflow);
        }
        Ok(d)
    }

    /// `G_LONG(k) = S + (N - k) * F`: what one Long is certain to get, times N.
    pub fn g_long(&self) -> Result<u128> {
        Ok(self.s as u128 + self.days_left()? * self.floor as u128)
    }

    /// `G_SHORT(k) = k * C - S`: what one Short has vested, times N.
    pub fn g_short(&self) -> Result<u128> {
        (self.k as u128 * self.cap as u128).checked_sub(self.s as u128).ok_or(MathError::MathOverflow)
    }

    /// `floor(q * G_side / (N * U))`, each side from its own numerator.
    pub fn owed(&self, side: Side, q: u64) -> Result<u64> {
        let g = match side {
            Side::Long => self.g_long()?,
            Side::Short => self.g_short()?,
        };
        let num = (q as u128).checked_mul(g).ok_or(MathError::MathOverflow)?;
        to_u64(num / self.den()?)
    }

    /// What a position of `q` that has been paid `paid` can collect now: `owed - paid`.
    /// `MathOverflow` if `paid > owed` (impossible for a well-formed position).
    pub fn claimable(&self, side: Side, q: u64, paid: u64) -> Result<u64> {
        self.owed(side, q)?.checked_sub(paid).ok_or(MathError::MathOverflow)
    }

    /// Settlement of `q` tokens once the month is final (k == N):
    /// LONG `floor(q * S / (N * U))`, SHORT `floor(q * (N * C - S) / (N * U))`.
    pub fn settle(&self, side: Side, q: u64) -> Result<u64> {
        if self.k != self.n {
            return Err(MathError::MonthNotFinal);
        }
        let num = match side {
            Side::Long => self.s as u128,
            Side::Short => (self.n as u128 * self.cap as u128)
                .checked_sub(self.s as u128)
                .ok_or(MathError::MathOverflow)?,
        };
        let num = (q as u128).checked_mul(num).ok_or(MathError::MathOverflow)?;
        to_u64(num / self.den()?)
    }

    /// Per-token Long fair value if every remaining day prints `x`:
    /// `floor((S + (N - k) * clamp(x)) / N)`.
    pub fn fair(&self, x: u32) -> Result<u64> {
        if self.n == 0 {
            return Err(MathError::MathOverflow);
        }
        let v = self.s as u128 + self.days_left()? * self.clamp(x) as u128;
        to_u64(v / self.n as u128)
    }

    /// Hard per-token bounds of a Long's value: `[floor(G_LONG / N), floor((S + (N - k) * C) / N)]`.
    /// The final Long value `floor(S_N / N)` always lies inside; at k == N both ends equal it.
    pub fn cone(&self) -> Result<(u64, u64)> {
        if self.n == 0 {
            return Err(MathError::MathOverflow);
        }
        let n = self.n as u128;
        let lo = self.g_long()? / n;
        let hi = (self.s as u128 + self.days_left()? * self.cap as u128) / n;
        Ok((to_u64(lo)?, to_u64(hi)?))
    }

    /// Hard per-token bounds of a Short's value:
    /// `[floor(G_SHORT / N), floor((G_SHORT + (N - k) * (C - F)) / N)]`.
    /// Not `cap - cone()`: the Short settles at `floor((N * C - S_N) / N) = C - ceil(S_N / N)`, one
    /// micro-dollar below `C - floor(S_N / N)` whenever N does not divide S_N.
    pub fn cone_short(&self) -> Result<(u64, u64)> {
        if self.n == 0 {
            return Err(MathError::MathOverflow);
        }
        let n = self.n as u128;
        let g = self.g_short()?;
        let lo = g / n;
        let width = (self.cap as u128).checked_sub(self.floor as u128).ok_or(MathError::MathOverflow)?;
        let hi = (g + self.days_left()? * width) / n;
        Ok((to_u64(lo)?, to_u64(hi)?))
    }
}

/// One ring slot as the sync loop sees it: the day it holds and its value. An empty slot reads
/// as day 0.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct RingSlot {
    pub day: u32,
    pub value: u32,
}

/// The time window of a series: day ids `start_day ..` and unix times on the index's clock.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SyncWindow {
    pub start_day: u32,
    pub start_ts: i64,
    pub day_secs: u32,
}

/// One day applied by `sync` (the `FixApplied` event): `k` is the count AFTER applying (1..=N),
/// `day = start_day + k - 1`, `x` the raw value, `c` the clamped value, `forced` when the ring had
/// moved past the day and `last_x` was repeated.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Applied {
    pub k: u8,
    pub day: u32,
    pub x: u32,
    pub c: u32,
    pub forced: bool,
}

/// Apply every ended day the ring can answer, up to `max_days`:
/// ```text
/// while k < N and applied < max_days:
///     d = start_day + k; end = start_ts + (k + 1) * day_secs
///     if now < end: stop                       (the day is still running)
///     slot = ring(d)                           (the caller returns ring[d % RING])
///     if slot.day == d: apply(slot.value)      (posted or carried fix)
///     elif slot.day > d: apply(last_x), forced (ring moved past d)
///     else: stop                               (not posted yet)
/// ```
/// `on_apply` sees each applied day (emit `FixApplied` from it). Returns the number applied.
/// The state is only written back when the whole loop succeeds.
pub fn sync<R, A>(
    st: &mut SeriesMath,
    w: &SyncWindow,
    now: i64,
    max_days: u8,
    mut ring: R,
    mut on_apply: A,
) -> Result<u8>
where
    R: FnMut(u32) -> RingSlot,
    A: FnMut(&Applied),
{
    let mut work = *st;
    let mut applied: u8 = 0;
    while work.k < work.n && applied < max_days {
        let d = w.start_day.checked_add(work.k as u32).ok_or(MathError::MathOverflow)?;
        let end = w.start_ts as i128 + (work.k as i128 + 1) * w.day_secs as i128;
        if (now as i128) < end {
            break;
        }
        let slot = ring(d);
        let (x, forced) = if slot.day == d {
            (slot.value, false)
        } else if slot.day > d {
            (work.last_x, true)
        } else {
            break;
        };
        let c = work.apply(x)?;
        applied += 1;
        on_apply(&Applied { k: work.k, day: d, x, c, forced });
    }
    *st = work;
    Ok(applied)
}

/// The same loop on a copy, for previews (keeper, UI): returns the synced state and the count.
pub fn preview_sync<R>(st: &SeriesMath, w: &SyncWindow, now: i64, max_days: u8, ring: R) -> Result<(SeriesMath, u8)>
where
    R: FnMut(u32) -> RingSlot,
{
    let mut copy = *st;
    let n = sync(&mut copy, w, now, max_days, ring, |_| {})?;
    Ok((copy, n))
}
