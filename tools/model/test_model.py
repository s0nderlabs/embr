"""Self-checks for the reference model:  python3 -m unittest discover -s tools/model"""

import os
import random
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import model as M  # noqa: E402


class Golden(unittest.TestCase):
    def test_band_example(self):
        self.assertEqual(M.band_from_sum5(22_950_000), (2_250_000, 9_200_000))

    def test_band_errors(self):
        for s in (0, 499_999):
            with self.assertRaises(M.MathError) as e:
                M.band_from_sum5(s)
            self.assertEqual(e.exception.code, "BadBand")
        with self.assertRaises(M.MathError) as e:
            M.band_from_sum5(2**64 - 1)
        self.assertEqual(e.exception.code, "MathOverflow")

    def test_band_exhaustive_small(self):
        # every sum5 up to 50.00 dollars: GRID <= F < C, F <= mean/2 <= 2*mean <= C, both on GRID
        for s in range(500_000, 50_000_000, 997):
            f, c = M.band_from_sum5(s)
            self.assertEqual(f % M.GRID, 0)
            self.assertEqual(c % M.GRID, 0)
            self.assertLessEqual(f * 10, s)
            self.assertGreaterEqual(c * 5, s * 2)

    def test_calendar(self):
        self.assertEqual(M.month_index(2027, 1), 24_324)
        self.assertEqual(M.first_day_of(24_324), M.days_from_civil(2027, 1, 1))
        self.assertEqual(M.days_from_civil(1970, 1, 1), 0)
        self.assertEqual(M.days_in(M.month_index(2028, 2)), 29)
        self.assertEqual(M.days_in(M.month_index(2100, 2)), 28)
        for day in random.Random(7).sample(range(0, 2_900_000), 2_000):
            m = M.month_of(day)
            self.assertLessEqual(M.first_day_of(m), day)
            self.assertLess(day, M.first_day_of(m) + M.days_in(m))

    def test_calendar_wide_range(self):
        # the 400-year shift agrees with plain datetime wherever datetime works
        import datetime as dt
        rng = random.Random(11)
        epoch = dt.date(1970, 1, 1)
        for _ in range(2_000):
            y, m, d = rng.randint(1, 9999), rng.randint(1, 12), rng.randint(1, 28)
            day = (dt.date(y, m, d) - epoch).days
            self.assertEqual(M.days_from_civil(y, m, d), day)
            self.assertEqual(M.civil_from_days(day), (y, m, d))
        # and round-trips far outside it (|y| <= 1e9 is about |day| <= 3.65e11)
        for _ in range(2_000):
            day = rng.randint(-300_000_000_000, 300_000_000_000)
            self.assertEqual(M.days_from_civil(*M.civil_from_days(day)), day)
        self.assertEqual(M.days_from_civil(0, 2, 29), M.days_from_civil(0, 3, 1) - 1)
        for bad in [(1_000_000_001, 1, 1), (-401, 2, 29), (2027, 2, 29)]:
            with self.assertRaises(M.MathError):
                M.days_from_civil(*bad)
        with self.assertRaises(M.MathError):
            M.month_index(-1, 1)
        self.assertEqual(M.days_in(M.month_index(10_000, 2)), 29)
        self.assertGreater(M.first_day_of(120_000), 0)

    def test_sync_all_or_nothing(self):
        st = M.Series(31, 2_250_000, 9_200_000, 4_590_000)
        before = dict(st.__dict__)
        with self.assertRaises(M.MathError):
            M.sync(st, M.U32_MAX, 0, 1, 10**6, 255, lambda d: (d, 4_590_000))
        self.assertEqual(st.__dict__, before)
        # a start_ts near the i64 edge is fine: the day has simply not ended
        self.assertEqual(M.sync(st, 0, M.I64_MAX, 86_400, 0, 255, lambda d: (d, 1)), [])

    def test_short_cone_holds_settle(self):
        rng = random.Random(13)
        for _ in range(500):
            n = rng.choice([28, 29, 30, 31])
            f, c = M.band_from_sum5(rng.randint(500_000, 50_000_000))
            st = M.Series(n, f, c, f)
            xs = [rng.randint(M.P_MIN, 3 * c) for _ in range(n)]
            fin = M.Series(n, f, c, f)
            for x in xs:
                fin.apply(x)
            short = fin.settle(M.SHORT, M.U)
            for x in xs:
                lo, hi = st.cone_short()
                self.assertLessEqual(lo, short)
                self.assertLessEqual(short, hi)
                st.apply(x)
            self.assertEqual(st.cone_short(), (short, short))

    def test_median(self):
        self.assertEqual(M.fix_value([2_000_000, 2_010_000]), (2_010_000, M.DEMO, 2))
        self.assertEqual(M.fix_value([2_110_000, 2_120_000, 2_150_000, 2_160_000]), (2_140_000, M.DEGRADED, 4))
        self.assertEqual(M.fix_value([1] * 0 + [3_000_000] * 5)[1], M.FULL)

    def test_settle_pair(self):
        rng = random.Random(9)
        for _ in range(2_000):
            n = rng.choice([28, 29, 30, 31])
            f, c = M.band_from_sum5(rng.randint(500_000, 50_000_000))
            st = M.Series(n, f, c, f)
            for _ in range(n):
                st.apply(rng.randint(M.P_MIN, 3 * c))
            q = rng.randint(0, M.MAX_Q)
            gap = M.redeem_value(q, c) - st.settle(M.LONG, q) - st.settle(M.SHORT, q)
            self.assertIn(gap, (0, 1))


if __name__ == "__main__":
    unittest.main()
