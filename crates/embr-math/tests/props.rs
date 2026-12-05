//! Property tests over seeded random months (deterministic xorshift, no extra deps).

use embr_math::*;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        // xorshift64*
        let mut x = self.0;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.0 = x;
        x.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }
    fn range(&mut self, lo: u64, hi: u64) -> u64 {
        lo + self.next() % (hi - lo + 1)
    }
    fn pick<T: Copy>(&mut self, xs: &[T]) -> T {
        xs[self.range(0, xs.len() as u64 - 1) as usize]
    }
}

/// A random listed month: N in 28..=31, a valid band, and N raw daily values that often leave
/// the band on either side.
fn random_month(r: &mut Rng) -> (SeriesMath, Vec<u32>) {
    let n = r.pick(&[28u8, 29, 30, 31]);
    let mean = if r.range(0, 9) == 0 { r.range(2_000, 100_000) } else { r.range(10, 2_000) } * TICK as u64;
    let band = band_from_sum5(mean * 5).unwrap();
    let st = SeriesMath::new(n, band.floor, band.cap, mean as u32).unwrap();
    let xs = (0..n)
        .map(|_| {
            let x = match r.range(0, 9) {
                0 => r.range(GRID as u64, band.floor as u64),
                1 => r.range(band.cap as u64, 3 * band.cap as u64),
                _ => mean * r.range(30, 200) / 100,
            };
            x.clamp(P_MIN as u64, P_MAX as u64) as u32
        })
        .collect();
    (st, xs)
}

fn random_q(r: &mut Rng) -> u64 {
    match r.range(0, 4) {
        0 => r.range(1, 1_000),
        1 => r.range(1, MAX_Q / LOT) * LOT,
        2 => MAX_Q,
        _ => r.range(1, 1_000) * U,
    }
}

#[test]
fn owed_is_monotone_and_never_exceeds_the_pair() {
    let mut r = Rng(0x0000_E3B5_2026_1205);
    let mut checks = 0u64;
    for _ in 0..3_000 {
        let (mut st, xs) = random_month(&mut r);
        let q = random_q(&mut r);
        let pair = redeem_value(q, st.cap).unwrap();
        let mut prev = (st.owed(Side::Long, q).unwrap(), st.owed(Side::Short, q).unwrap());
        for x in xs {
            // numerators: q*G_L + q*G_S = q*((N-k)*F + k*C) <= q*N*C
            let nl = st.g_long().unwrap() + st.g_short().unwrap();
            assert!(nl <= st.n as u128 * st.cap as u128);
            assert!(prev.0 + prev.1 <= pair, "owed sum above the pair value");
            st.apply(x).unwrap();
            let now = (st.owed(Side::Long, q).unwrap(), st.owed(Side::Short, q).unwrap());
            assert!(now.0 >= prev.0 && now.1 >= prev.1, "owed went down");
            prev = now;
            checks += 1;
        }
        // at settle the numerators are exactly N*C (Long + Short = C per token)
        assert_eq!(st.g_long().unwrap() + st.g_short().unwrap(), st.n as u128 * st.cap as u128);
        assert!(prev.0 + prev.1 <= pair);
        assert!(pair - (prev.0 + prev.1) <= 1);
    }
    assert!(checks > 80_000);
}

#[test]
fn settle_pair_equals_redeem_within_dust() {
    let mut r = Rng(0xD057_0001);
    for _ in 0..5_000 {
        let (mut st, xs) = random_month(&mut r);
        for x in xs {
            st.apply(x).unwrap();
        }
        for _ in 0..8 {
            let q = random_q(&mut r);
            let l = st.settle(Side::Long, q).unwrap();
            let s = st.settle(Side::Short, q).unwrap();
            let red = redeem_value(q, st.cap).unwrap();
            assert!(l + s <= red && red - (l + s) <= 1, "q {q} l {l} s {s} redeem {red}");
            // a position held all month is paid exactly its settle value
            assert_eq!(st.owed(Side::Long, q).unwrap(), l);
            assert_eq!(st.owed(Side::Short, q).unwrap(), s);
            // mint costs at most 1 more than redeem, and exactly the same on LOT
            let m = mint_cost(q, st.cap).unwrap();
            assert!(m - red <= 1);
            if q % LOT == 0 {
                assert_eq!(m, red);
            }
        }
        assert_eq!(st.apply(1).unwrap_err(), MathError::MonthFinal);
    }
}

#[test]
fn cone_contains_fair_and_the_final_value() {
    let mut r = Rng(0xC0DE_0002);
    for _ in 0..2_000 {
        let (mut st, xs) = random_month(&mut r);
        let mut fin = st;
        for &x in &xs {
            fin.apply(x).unwrap();
        }
        let final_per_token = fin.settle(Side::Long, U).unwrap();
        let final_short = fin.settle(Side::Short, U).unwrap();
        for &x in &xs {
            let (lo, hi) = st.cone().unwrap();
            assert!(lo <= final_per_token && final_per_token <= hi);
            let (slo, shi) = st.cone_short().unwrap();
            assert!(slo <= final_short && final_short <= shi, "{slo} {final_short} {shi}");
            for probe in [0u32, st.floor, x, st.cap, u32::MAX] {
                let f = st.fair(probe).unwrap();
                assert!(lo <= f && f <= hi);
            }
            assert_eq!(st.settle(Side::Long, U).unwrap_err(), MathError::MonthNotFinal);
            st.apply(x).unwrap();
        }
        assert_eq!(st.cone().unwrap(), (final_per_token, final_per_token));
        assert_eq!(st.cone_short().unwrap(), (final_short, final_short));
    }
}

#[test]
fn sync_is_clock_independent_and_forces_past_overrun() {
    let mut r = Rng(0x5EED_0003);
    for _ in 0..500 {
        let (st0, xs) = random_month(&mut r);
        let start_day = 20_819u32 + r.range(0, 3_000) as u32;
        let mut results = Vec::new();
        for clk in [
            Clock::REAL,
            Clock { epoch_ts: 1_796_000_000, epoch_day: start_day - 3, day_secs: 600 },
            Clock { epoch_ts: 1_800_000_000, epoch_day: start_day, day_secs: 24 },
        ] {
            let start_ts = clk.day_start(start_day).unwrap();
            let w = SyncWindow { start_day, start_ts, day_secs: clk.day_secs };
            let mut st = st0;
            let mut log = Vec::new();
            // sync every 1.5 days, a fix posted the instant each day ends
            let mut t = 0u64;
            while !st.is_final() {
                t += 3;
                let now = start_ts + (t * clk.day_secs as u64 / 2) as i64;
                let ring = |d: u32| {
                    let i = d - start_day;
                    let posted = clk.day_start(d + 1).unwrap() <= now && (i as usize) < xs.len();
                    if posted {
                        RingSlot { day: d, value: xs[i as usize] }
                    } else {
                        RingSlot::default()
                    }
                };
                sync(&mut st, &w, now, 255, ring, |a| log.push(*a)).unwrap();
            }
            assert!(log.iter().all(|a| !a.forced));
            results.push((st, log));
        }
        assert_eq!(results[0], results[1]);
        assert_eq!(results[0], results[2]);

        // ring overrun: every slot already holds day + 64 -> all forced, value = x0 repeated
        let w = SyncWindow { start_day, start_ts: 0, day_secs: 86_400 };
        let mut st = st0;
        let n = sync(&mut st, &w, i64::MAX, 255, |d| RingSlot { day: d + RING, value: 1 }, |a| assert!(a.forced))
            .unwrap();
        assert_eq!(n, st.n);
        assert_eq!(st.s, st.n as u64 * st0.clamp(st0.last_x) as u64);

        // nothing posted: nothing applies; a day still running: nothing applies
        let mut st = st0;
        assert_eq!(sync(&mut st, &w, i64::MAX, 255, |_| RingSlot::default(), |_| {}).unwrap(), 0);
        assert_eq!(sync(&mut st, &w, 86_399, 255, |d| RingSlot { day: d, value: 1 }, |_| {}).unwrap(), 0);
        assert_eq!(sync(&mut st, &w, 86_400, 255, |d| RingSlot { day: d, value: 1 }, |_| {}).unwrap(), 1);
        // max_days caps the loop
        assert_eq!(sync(&mut st, &w, i64::MAX, 2, |d| RingSlot { day: d, value: 1 }, |_| {}).unwrap(), 2);
        assert_eq!(st.k, 3);
    }
}

#[test]
fn calendar_round_trips() {
    let mut r = Rng(0xCA1E_0004);
    for _ in 0..200_000 {
        let day = r.range(0, 4_000_000) as i64 - 1_000_000;
        let (y, m, d) = civil_from_days(day).unwrap();
        assert_eq!(days_from_civil(y, m, d).unwrap(), day);
    }
    for m in 1970 * 12..2400 * 12 {
        let f = first_day_of(m).unwrap();
        assert_eq!(first_day_of(m + 1).unwrap() - f, days_in(m) as u32);
        assert_eq!(month_of(f), m);
        assert_eq!(month_of(f + days_in(m) as u32 - 1), m);
    }
    for _ in 0..20_000 {
        let clk = Clock {
            epoch_ts: r.range(0, 2_000_000_000) as i64,
            epoch_day: r.range(0, 30_000) as u32,
            day_secs: r.pick(&[1u32, 24, 600, 86_400]),
        };
        let d = r.range(0, 60_000) as u32;
        let s = clk.day_start(d).unwrap();
        assert_eq!(clk.day_id(s).unwrap(), d);
        assert_eq!(clk.day_id(s + clk.day_secs as i64 - 1).unwrap(), d);
        if d > 0 {
            assert_eq!(clk.day_id(s - 1).unwrap(), d - 1);
        }
    }
}

#[test]
fn median_properties() {
    let mut r = Rng(0x3ED1_0005);
    for _ in 0..50_000 {
        let n = r.range(1, 16) as usize;
        let vals: Vec<u32> = (0..n).map(|_| r.range(10, 100_000) as u32 * TICK).collect();
        let f = fix_value(&vals).unwrap();
        let lo = *vals.iter().min().unwrap();
        let hi = *vals.iter().max().unwrap();
        assert!(lo <= f.value && f.value <= hi);
        assert_eq!(f.value % TICK, 0);
        assert_eq!(f.n as usize, n);
        let mut rev = vals.clone();
        rev.reverse();
        assert_eq!(fix_value(&rev).unwrap(), f, "order does not matter");
    }
}

/// Garbage account data and extreme inputs return errors; nothing panics (debug build, so any
/// arithmetic overflow would panic here).
#[test]
fn never_panics_on_garbage() {
    let mut r = Rng(0xBAD_0006);
    for _ in 0..200_000 {
        let st = SeriesMath {
            n: r.next() as u8,
            floor: r.next() as u32,
            cap: r.next() as u32,
            k: r.next() as u8,
            s: r.next(),
            last_x: r.next() as u32,
        };
        let q = r.next();
        let x = r.next() as u32;
        let _ = st.g_long();
        let _ = st.g_short();
        let _ = st.owed(Side::Long, q);
        let _ = st.owed(Side::Short, q);
        let _ = st.claimable(Side::Short, q, r.next());
        let _ = st.settle(Side::Long, q);
        let _ = st.settle(Side::Short, q);
        let _ = st.fair(x);
        let _ = st.cone();
        let _ = st.cone_short();
        let mut st2 = st;
        let _ = st2.apply(x);
        let w = SyncWindow { start_day: r.next() as u32, start_ts: r.next() as i64, day_secs: r.next() as u32 };
        let mut st3 = st;
        let _ = sync(&mut st3, &w, r.next() as i64, 255, |d| RingSlot { day: d ^ 1, value: x }, |_| {});
        let _ = mint_cost(q, x);
        let _ = redeem_value(q, x);
        let _ = check_trade_q(q);
        let _ = band_from_sum5(r.next());
        let _ = days_from_civil(r.next() as i64, r.next() as u32 % 14, r.next() as u32 % 33);
        let _ = civil_from_days(r.next() as i64);
        let _ = first_day_of(r.next() as u32);
        let _ = month_of(r.next() as u32);
        let _ = month_index(r.next() as i64, r.next() as u32 % 14);
        let clk = Clock { epoch_ts: r.next() as i64, epoch_day: r.next() as u32, day_secs: r.next() as u32 % 3 };
        let _ = clk.day_id(r.next() as i64);
        let _ = clk.day_start(r.next() as u32);
        let vals: Vec<u32> = (0..r.range(0, 20)).map(|_| r.next() as u32).collect();
        let _ = fix_value(&vals);
        let _ = median(&vals);
    }
    for (y, m, d) in [(i64::MIN, 1, 1), (i64::MAX, 12, 31)] {
        assert_eq!(days_from_civil(y, m, d).unwrap_err(), MathError::BadDate);
    }
    assert_eq!(civil_from_days(i64::MIN).unwrap_err(), MathError::BadDate);
    assert_eq!(first_day_of(u32::MAX).unwrap_err(), MathError::BadDate);
    assert_eq!(first_day_of(1969 * 12 + 11).unwrap_err(), MathError::BadDate);
}

#[test]
fn golden_examples() {
    assert_eq!(band_from_sum5(22_950_000).unwrap(), Band { floor: 2_250_000, cap: 9_200_000 });
    assert_eq!(month_index(2027, 1).unwrap(), 24_324);
    assert_eq!(first_day_of(24_324).unwrap(), 20_819);
    assert_eq!(days_in(24_324), 31);
    assert_eq!(days_in(month_index(2028, 2).unwrap()), 29);
    // SEEDED band of an index whose first value is $4.59
    assert_eq!(band_from_sum5(sum5_seeded(4_590_000)).unwrap(), Band { floor: 2_250_000, cap: 9_200_000 });
    // at k = 0 a Long is paid F/U per token at once, a Short 0
    let st = SeriesMath::new(31, 2_250_000, 9_200_000, 4_590_000).unwrap();
    assert_eq!(st.owed(Side::Long, U).unwrap(), 2_250_000);
    assert_eq!(st.owed(Side::Short, U).unwrap(), 0);
    assert_eq!(mint_cost(U, 9_200_000).unwrap(), 9_200_000);
    assert_eq!(fix_value(&[2_110_000, 2_120_000, 2_150_000, 2_160_000]).unwrap().value, 2_140_000);
    assert_eq!(check_trade_q(5_000).unwrap_err(), MathError::NotTradeLot);
}
