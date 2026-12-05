//! Calendar (DESIGN section 2): proleptic Gregorian civil dates, day ids counted from
//! 1970-01-01, month index `m = year * 12 + (month - 1)`, and the per-index clock.

use crate::{MathError, Result};

/// Years outside this range are rejected so the arithmetic below can never overflow.
const MAX_ABS_YEAR: i64 = 1_000_000_000;
/// Day ids outside this range are rejected by `civil_from_days`.
const MAX_ABS_DAY: i64 = 1 << 40;

pub const fn is_leap(y: i64) -> bool {
    (y % 4 == 0 && y % 100 != 0) || y % 400 == 0
}

/// Days in civil month `m` (1..=12) of year `y`; 0 for an invalid month.
pub const fn days_in_civil_month(y: i64, m: u32) -> u32 {
    match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if is_leap(y) {
                29
            } else {
                28
            }
        }
        _ => 0,
    }
}

/// Days since 1970-01-01 of civil date y-m-d (negative before 1970). `BadDate` if the date does
/// not exist or |y| > 1e9.
pub fn days_from_civil(y: i64, m: u32, d: u32) -> Result<i64> {
    if !(1..=12).contains(&m) || y.unsigned_abs() > MAX_ABS_YEAR as u64 {
        return Err(MathError::BadDate);
    }
    if d < 1 || d > days_in_civil_month(y, m) {
        return Err(MathError::BadDate);
    }
    // March-based year: the leap day is the last day of the shifted year.
    let y = if m <= 2 { y - 1 } else { y };
    let era = (if y >= 0 { y } else { y - 399 }) / 400;
    let yoe = y - era * 400; // 0..=399
    let mp = ((m + 9) % 12) as i64; // March = 0
    let doy = (153 * mp + 2) / 5 + d as i64 - 1; // 0..=365
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy; // 0..=146096
    Ok(era * 146_097 + doe - 719_468)
}

/// Civil date (y, m, d) of a day id. `BadDate` if |day| > 2^40.
pub fn civil_from_days(day: i64) -> Result<(i64, u32, u32)> {
    if day.unsigned_abs() > MAX_ABS_DAY as u64 {
        return Err(MathError::BadDate);
    }
    let z = day + 719_468;
    let era = (if z >= 0 { z } else { z - 146_096 }) / 146_097;
    let doe = z - era * 146_097; // 0..=146096
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365; // 0..=399
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100); // 0..=365
    let mp = (5 * doy + 2) / 153; // 0..=11
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = (if mp < 10 { mp + 3 } else { mp - 9 }) as u32;
    let y = yoe + era * 400 + (if m <= 2 { 1 } else { 0 });
    Ok((y, m, d))
}

/// Month index of civil year `y` and month `mo` (1..=12). Jan 2027 = 24_324.
pub fn month_index(y: i64, mo: u32) -> Result<u32> {
    if !(1..=12).contains(&mo) || y < 0 {
        return Err(MathError::BadDate);
    }
    let m = (y as i128) * 12 + (mo as i128 - 1);
    u32::try_from(m).map_err(|_| MathError::BadDate)
}

/// Day id of the first day of month index `m`. `BadDate` before 1970 or past u32 day ids.
pub fn first_day_of(m: u32) -> Result<u32> {
    let y = (m / 12) as i64;
    let mo = m % 12 + 1;
    let days = days_from_civil(y, mo, 1)?;
    u32::try_from(days).map_err(|_| MathError::BadDate)
}

/// Number of days in month index `m` (28..=31).
pub const fn days_in(m: u32) -> u8 {
    days_in_civil_month((m / 12) as i64, m % 12 + 1) as u8
}

/// Month index of a day id.
pub fn month_of(day: u32) -> u32 {
    // A u32 day id is always inside civil_from_days's range and gives a year below 12M, so
    // neither the call nor the month index can fail.
    match civil_from_days(day as i64) {
        Ok((y, m, _)) => (y as u32) * 12 + (m - 1),
        Err(_) => 0,
    }
}

/// The clock of one GpuIndex: `day_id(t) = epoch_day + (t - epoch_ts) / day_secs`.
/// Real indexes use (0, 0, 86_400); demo-clock indexes use a short `day_secs`, `epoch_day` = a
/// real date and `epoch_ts` = go-live time.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Clock {
    pub epoch_ts: i64,
    pub epoch_day: u32,
    pub day_secs: u32,
}

impl Clock {
    pub const REAL: Clock = Clock { epoch_ts: 0, epoch_day: 0, day_secs: 86_400 };

    /// Day id containing unix time `t`. Division floors (a time before `epoch_ts` belongs to an
    /// earlier day). `MathOverflow` if `day_secs` is 0 or the result is not a u32.
    pub fn day_id(&self, t: i64) -> Result<u32> {
        if self.day_secs == 0 {
            return Err(MathError::MathOverflow);
        }
        let elapsed = (t as i128 - self.epoch_ts as i128).div_euclid(self.day_secs as i128);
        let d = self.epoch_day as i128 + elapsed;
        u32::try_from(d).map_err(|_| MathError::MathOverflow)
    }

    /// Unix time at which day `d` starts: `epoch_ts + (d - epoch_day) * day_secs`.
    pub fn day_start(&self, d: u32) -> Result<i64> {
        let v = self.epoch_ts as i128 + (d as i128 - self.epoch_day as i128) * self.day_secs as i128;
        i64::try_from(v).map_err(|_| MathError::MathOverflow)
    }
}
