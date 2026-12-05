//! The daily fix: median of the posted cloud values, rounded to the cent, status from the count.

use crate::{to_u32, FixStatus, MathError, Result, MAX_VALUES, P_MAX, P_MIN, TICK};

/// Round half up to the cent: `(v + 5_000) / 10_000 * 10_000` (taken in u64, cannot overflow).
pub const fn cent_round(v: u32) -> u64 {
    (v as u64 + 5_000) / 10_000 * 10_000
}

/// FULL if n >= 5, DEGRADED if n >= 3, else DEMO.
pub const fn status_from_n(n: usize) -> FixStatus {
    if n >= 5 {
        FixStatus::Full
    } else if n >= 3 {
        FixStatus::Degraded
    } else {
        FixStatus::Demo
    }
}

/// Median of `values` without validation: odd count takes the middle, even count the floor mean
/// of the two middles. `BadValueCount` if the slice is empty or longer than MAX_VALUES.
pub fn median(values: &[u32]) -> Result<u32> {
    let n = values.len();
    if n == 0 || n > MAX_VALUES {
        return Err(MathError::BadValueCount);
    }
    let mut buf = [0u32; MAX_VALUES];
    buf[..n].copy_from_slice(values);
    let s = &mut buf[..n];
    // insertion sort, at most 16 values
    for i in 1..n {
        let mut j = i;
        while j > 0 && s[j - 1] > s[j] {
            s.swap(j - 1, j);
            j -= 1;
        }
    }
    Ok(if n % 2 == 1 {
        s[n / 2]
    } else {
        // the floor mean of two u32 values is at most the larger one
        ((s[n / 2 - 1] as u64 + s[n / 2] as u64) / 2) as u32
    })
}

/// One posted fix, as stored in the ring.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FixValue {
    pub value: u32,
    pub status: FixStatus,
    pub n: u8,
}

/// Validate and reduce the values of a `post_fix`. Checks, in this order: the count (1..=16,
/// `BadValueCount`), then each value in input order: on TICK (`ValueOffTick`), inside
/// [P_MIN, P_MAX] (`ValueOutOfRange`). Value = cent-rounded median, status from the count.
pub fn fix_value(values: &[u32]) -> Result<FixValue> {
    let n = values.len();
    if n == 0 || n > MAX_VALUES {
        return Err(MathError::BadValueCount);
    }
    for &v in values {
        if v % TICK != 0 {
            return Err(MathError::ValueOffTick);
        }
        if !(P_MIN..=P_MAX).contains(&v) {
            return Err(MathError::ValueOutOfRange);
        }
    }
    let value = to_u32(cent_round(median(values)?) as u128)?;
    Ok(FixValue { value, status: status_from_n(n), n: n as u8 })
}
