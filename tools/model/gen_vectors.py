"""Generate embr golden vectors from the reference model.

    python3 tools/model/gen_vectors.py            # writes programs/embr/tests/vectors/*.json
    python3 tools/model/gen_vectors.py --check    # regenerates in memory, fails if files differ

Every integer in the JSON is a decimal string (u64 values do not fit a JS number); booleans stay
booleans. Output is deterministic (fixed seeds, sorted keys).
"""

from __future__ import annotations

import json
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import model as M  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "programs", "embr", "tests", "vectors")


def strint(v):
    if isinstance(v, bool):
        return v
    if isinstance(v, int):
        return str(v)
    if isinstance(v, (list, tuple)):
        return [strint(x) for x in v]
    if isinstance(v, dict):
        return {k: strint(x) for k, x in v.items()}
    return v


def err_or(fn):
    try:
        return fn(), None
    except M.MathError as e:
        return None, e.code


# ---------------------------------------------------------------------------------------------
# calendar
# ---------------------------------------------------------------------------------------------


def gen_calendar(rng: random.Random) -> dict:
    dates = []
    fixed = [
        (1970, 1, 1), (1969, 12, 31), (1600, 3, 1), (2000, 2, 29), (2000, 3, 1), (2024, 2, 29),
        (2026, 12, 5), (2026, 12, 31), (2027, 1, 1), (2027, 1, 31), (2027, 2, 28), (2028, 2, 29),
        (2100, 2, 28), (2100, 3, 1), (2400, 2, 29), (2038, 1, 19), (2106, 2, 7), (9999, 12, 31),
        # impossible dates
        (2027, 2, 29), (2100, 2, 29), (2026, 13, 1), (2026, 0, 10), (2026, 4, 31), (2026, 6, 0),
        (2026, 1, 32),
        # outside datetime's 1..9999 and the |y| <= 1e9 limit
        (0, 1, 1), (0, 2, 29), (-1, 12, 31), (-400, 3, 1), (-401, 2, 29), (10000, 1, 1),
        (99999, 2, 29), (100000, 2, 29), (1_000_000_000, 12, 31), (-1_000_000_000, 1, 1),
        (1_000_000_001, 1, 1), (-1_000_000_001, 12, 31),
    ]
    for _ in range(300):
        fixed.append((rng.randint(1600, 9999), rng.randint(1, 12), rng.randint(1, 28)))
    for y, m, d in fixed:
        v, e = err_or(lambda: M.days_from_civil(y, m, d))
        dates.append({"y": y, "m": m, "d": d, "day": v} if e is None else {"y": y, "m": m, "d": d, "error": e})

    civil = []
    days = [0, -1, 59, 365, 10_957, 11_016, 20_792, 20_818, 24_855, 2_932_896, -135_080,
            -719_528, 2_932_897, 2**32 - 1, 2**40, -(2**40), 2**40 + 1, -(2**40) - 1]
    for _ in range(300):
        days.append(rng.randint(-100_000, 2_900_000))
    for _ in range(50):
        days.append(rng.randint(-(2**40), 2**40))
    for day in days:
        v, e = err_or(lambda: M.civil_from_days(day))
        civil.append({"day": day, "y": v[0], "m": v[1], "d": v[2]} if e is None else {"day": day, "error": e})

    month_index = []
    pairs = [(2027, 1), (0, 1), (1970, 1), (-1, 1), (2027, 0), (2027, 13), (357_913_941, 4),
             (357_913_941, 5), (1_000_000_000, 1)]
    pairs += [(rng.randint(0, 357_913_940), rng.randint(1, 12)) for _ in range(40)]
    for y, mo in pairs:
        v, e = err_or(lambda: M.month_index(y, mo))
        month_index.append({"y": y, "mo": mo, "m": v} if e is None else {"y": y, "mo": mo, "error": e})

    months = []
    ms = [M.month_index(2027, 1), M.month_index(2026, 12), M.month_index(2027, 2), M.month_index(2028, 2),
          M.month_index(2100, 2), M.month_index(1970, 1), M.month_index(1969, 12), 0,
          120_000, 140_000, 141_740, 141_741, 2**32 - 1]
    ms += [rng.randint(1970 * 12, 9998 * 12) for _ in range(300)]
    ms += [rng.randint(0, 2**32 - 1) for _ in range(40)]
    for m in ms:
        f, e = err_or(lambda: M.first_day_of(m))
        if e is None:
            months.append({"m": m, "first_day": f, "days_in": M.days_in(m)})
        else:
            months.append({"m": m, "error": e})

    month_of = []
    month_days = [0, 30, 31, 20_818, 20_819, 20_848, 20_849, 2**32 - 1]
    month_days += [rng.randint(0, 2_900_000) for _ in range(300)] + [rng.randint(0, 2**32 - 1) for _ in range(40)]
    for day in month_days:
        month_of.append({"day": day, "m": M.month_of(day)})

    clock = []
    clocks = [(0, 0, 86_400), (1_796_000_000, 20_816, 600), (1_800_000_000, 20_816, 24), (5, 3, 7)]
    for ets, eday, secs in clocks:
        ts = [ets, ets - 1, ets + secs - 1, ets + secs, ets - eday * secs, ets - eday * secs - 1]
        ts += [ets + rng.randint(-eday * secs, 100_000 * secs) for _ in range(40)]
        for t in ts:
            v, e = err_or(lambda: M.day_id(ets, eday, secs, t))
            row = {"epoch_ts": ets, "epoch_day": eday, "day_secs": secs, "t": t}
            row.update({"day_id": v} if e is None else {"error": e})
            clock.append(row)
        for d in [0, eday, eday + 1, eday + 31] + [rng.randint(0, 3_000_000) for _ in range(20)]:
            clock_row = {"epoch_ts": ets, "epoch_day": eday, "day_secs": secs, "d": d,
                         "day_start": M.day_start(ets, eday, secs, d)}
            clock.append(clock_row)
    return {"dates": dates, "civil": civil, "month_index": month_index, "months": months, "month_of": month_of,
            "clock": clock}


# ---------------------------------------------------------------------------------------------
# band, median, pure helpers
# ---------------------------------------------------------------------------------------------


def gen_band(rng: random.Random) -> list:
    sums = [22_950_000, 0, 1, 499_999, 500_000, 500_001, 5 * M.P_MIN, 5 * M.P_MAX, 624_999, 625_000,
            625_001, 999_999, 1_000_000, 1_000_001, 125_000, 250_000, 375_000, 10_737_418_239,
            10_737_418_240, 10_737_368_750, 10_737_368_751, 2**64 - 1, 2**63]
    for k in range(1, 60):
        sums += [k * 125_000 - 1, k * 125_000, k * 125_000 + 1, k * 500_000 - 1, k * 500_000]
    for _ in range(400):
        sums.append(5 * rng.randint(M.P_MIN // M.TICK, 2_000) * M.TICK + rng.choice([0, 10_000, 20_000, 30_000, 40_000]))
    for _ in range(100):
        sums.append(rng.randint(0, 6 * M.P_MAX))
    out = []
    for s in sums:
        v, e = err_or(lambda: M.band_from_sum5(s))
        out.append({"sum5": s, "floor": v[0], "cap": v[1]} if e is None else {"sum5": s, "error": e})
    return out


def gen_median(rng: random.Random) -> list:
    cases = [
        [4_590_000],
        [2_000_000, 2_010_000],  # even, mean ends in 5_000 -> rounds up to 2_010_000
        [2_000_000, 2_020_000],
        [100_000, 100_000],
        [1_000_000_000] * 16,
        [3_000_000, 1_000_000, 2_000_000],
        [5_000_000, 1_000_000, 4_000_000, 2_000_000],  # sorted middles 2.00, 4.00 -> 3.00
        [1_990_000, 2_000_000, 2_010_000, 2_020_000, 2_030_000],
        [2_110_000, 2_120_000, 2_150_000, 2_160_000],  # (2.12 + 2.15) / 2 = 2.135 -> 2.14
        [],
        [1_000_000] * 17,
        [1_000_000, 1_005_000],
        [1_000_000, 90_000],
        [1_000_000, 1_000_010_000],
        [90_000, 1_005_000],  # first error wins: 90_000 is on tick but out of range
        [1_005_000, 90_000],  # off tick first
        [2**32 - 1],
    ]
    for _ in range(400):
        n = rng.randint(1, 16)
        base = rng.randint(10, 3_000)
        cases.append([max(M.P_MIN, min(M.P_MAX, (base + rng.randint(-40, 40)) * M.TICK)) for _ in range(n)])
    out = []
    for vals in cases:
        v, e = err_or(lambda: M.fix_value(vals))
        if e is None:
            out.append({"values": vals, "value": v[0], "status": v[1], "n": v[2]})
        else:
            out.append({"values": vals, "error": e})
    return out


def gen_pure(rng: random.Random) -> dict:
    money = []
    qs = [0, 1, 37, 99, 100, 101, 10_000, M.U, M.MAX_Q, 2**64 - 1]
    caps = [50_000, 200_000, 9_200_000, 2_000_000_000, 2**32 - 1]
    for q in qs:
        for c in caps:
            money.append((q, c))
    for _ in range(300):
        money.append((rng.randint(0, M.MAX_Q), rng.randint(1, 4_000) * M.GRID))
    mr = []
    for q, c in money:
        a, ea = err_or(lambda: M.mint_cost(q, c))
        b, eb = err_or(lambda: M.redeem_value(q, c))
        row = {"q": q, "cap": c}
        row["mint_cost"] = a if ea is None else {"error": ea}
        row["redeem_value"] = b if eb is None else {"error": eb}
        mr.append(row)
    cq = []
    for q in [0, 1, 99, 100, 101, 10_000, M.MAX_Q, M.MAX_Q + 100, M.MAX_Q - 100, 2**64 - 1]:
        _, e = err_or(lambda: M.check_q(q))
        cq.append({"q": q, "error": e} if e else {"q": q, "ok": True})
    return {"money": mr, "check_q": cq}


# ---------------------------------------------------------------------------------------------
# months (ledger scripts)
# ---------------------------------------------------------------------------------------------


class Month:
    """Builds one scripted month: clock, band, fixes, ops with expectations; asserts invariants."""

    def __init__(self, name, month, clock, sum5=None, band=None, x0=None):
        self.name = name
        self.month = month
        self.clock = clock  # (epoch_ts, epoch_day, day_secs)
        ets, eday, secs = clock
        self.start_day = M.first_day_of(month)
        self.n = M.days_in(month)
        self.start_ts = M.day_start(ets, eday, secs, self.start_day)
        self.secs = secs
        if band is None:
            band = M.band_from_sum5(sum5)
        self.floor, self.cap = band
        self.sum5 = sum5
        self.x0 = x0 if x0 is not None else (sum5 // 5 // M.TICK * M.TICK if sum5 else self.floor)
        self.fixes: list[tuple[int, int, int]] = []
        self.ops: list[dict] = []
        self.sim = None

    def ts(self, k_num: int, den: int = 100) -> int:
        """Timestamp at (k_num / den) days after the month start."""
        return self.start_ts + (k_num * self.secs) // den

    def post_days(self, xs: list[int], delay_pct: list[int] | int = 10, first: int | None = None):
        """Fixes for consecutive days starting at `first` (default start_day). posted_ts is the end of
        the day plus a delay (percent of a day), never earlier than the previous post."""
        d0 = self.start_day if first is None else first
        last_posted = self.fixes[-1][2] if self.fixes else -(2**62)
        for i, x in enumerate(xs):
            d = d0 + i
            delay = delay_pct if isinstance(delay_pct, int) else delay_pct[i]
            ets, eday, secs = self.clock
            p = M.day_start(ets, eday, secs, d + 1) + (delay * secs) // 100
            p = max(p, last_posted)
            last_posted = p
            self.fixes.append((d, x, p))

    def start(self):
        self.sim = M.Sim(self.n, self.floor, self.cap, self.x0, self.start_day, self.start_ts, self.secs, self.fixes)

    def op(self, **op) -> dict:
        exp = self.sim.run(op)
        self.sim.check_invariants()
        self.ops.append({"op": op, "expect": exp})
        return exp

    def sync(self, now, max_days=255):
        return self.op(op="sync", now=now, max_days=max_days)

    def drain(self):
        """Settle every balance and close every position (k must be N)."""
        sim = self.sim
        for pid in sorted(sim.pos):
            if not sim.pos[pid]["closed"]:
                self.op(op="claim", id=pid)
        for (owner, side), b in sorted(sim.bal.items()):
            if b > 0:
                self.op(op="settle", owner=owner, side=side, q=b)
        assert sim.supply == [0, 0]
        assert sim.ledger >= 0
        assert sim.ledger <= sim.payout_events, ("dust bound", sim.ledger, sim.payout_events)
        for p in sim.pos.values():
            if not p.get("unstreamed"):
                assert p["paid"] == sim.st.settle(p["side"], p["q"]), "position total == settle value"

    def dump(self) -> dict:
        ets, eday, secs = self.clock
        return {
            "name": self.name,
            "month": self.month,
            "clock": {"epoch_ts": ets, "epoch_day": eday, "day_secs": secs},
            "start_day": self.start_day,
            "n": self.n,
            "start_ts": self.start_ts,
            "sum5": self.sum5,
            "floor": self.floor,
            "cap": self.cap,
            "x0": self.x0,
            "fixes": [list(f) for f in self.fixes],
            "ops": self.ops,
            "final_dust": self.sim.ledger,
        }


JAN27 = M.month_index(2027, 1)
NOV27 = M.month_index(2027, 11)
REAL = (0, 0, 86_400)


def month_band_example() -> Month:
    m = Month("band_example_jan27", JAN27, REAL, sum5=22_950_000)
    assert (m.floor, m.cap) == (2_250_000, 9_200_000)
    xs = [4_590_000 + ((i * 7) % 11 - 5) * 10_000 for i in range(m.n)]
    m.post_days(xs)
    m.start()
    m.op(op="mint", owner="a", q=10 * M.U)
    m.op(op="stream", owner="a", side=M.LONG, q=4 * M.U)
    m.op(op="stream", owner="a", side=M.SHORT, q=3 * M.U)
    m.op(op="settle", owner="a", side=M.LONG, q=M.U)  # MonthNotFinal
    for k in range(1, m.n + 1):
        m.sync(m.ts(k * 100 + 50))
        if k % 7 == 0:
            for pid in range(2):
                m.op(op="claim", id=pid)
    m.op(op="stream", owner="a", side=M.LONG, q=M.U)  # MonthFinal
    m.drain()
    m.op(op="claim", id=0)  # PositionClosed
    return m


def month_ex4(kind: str) -> Month:
    sum5 = 5 * 2_000_000  # F 1.00, C 4.00
    m = Month(f"ex4_{kind}_nov27", NOV27, REAL, sum5=sum5)
    assert (m.floor, m.cap) == (1_000_000, 4_000_000)
    if kind == "above_cap":
        xs = [4_000_000 + 10_000 * (1 + i % 5) * 50 for i in range(m.n)]
    else:
        xs = [M.P_MIN + 10_000 * (i % 9) * 10 for i in range(m.n)]
    m.post_days(xs)
    m.start()
    m.op(op="mint", owner="a", q=3 * M.U)
    m.op(op="mint", owner="b", q=2 * M.U)
    m.op(op="stream", owner="b", side=M.SHORT, q=M.U)
    m.op(op="stream", owner="a", side=M.LONG, q=M.U)
    m.sync(m.ts(m.n * 100 + 50))
    exp = m.sim.st
    if kind == "above_cap":
        assert exp.s == m.n * m.cap
    else:
        assert exp.s == m.n * m.floor
    m.drain()
    return m


def month_dust() -> Month:
    # 31-day month, band that makes S not divisible by N
    m = Month("ex6_dust_jan27", JAN27, REAL, sum5=5 * 3_330_000)
    xs = [3_330_000 + 10_000 * ((i * 13) % 17) for i in range(m.n)]
    m.post_days(xs)
    m.start()
    m.op(op="mint", owner="a", q=1)
    m.op(op="mint", owner="b", q=37)
    m.op(op="mint", owner="c", q=M.LOT)
    m.op(op="mint", owner="d", q=M.LOT + 1)
    m.op(op="stream", owner="a", side=M.LONG, q=1)
    m.op(op="stream", owner="b", side=M.SHORT, q=37)
    m.op(op="stream", owner="c", side=M.LONG, q=M.LOT)
    m.op(op="stream", owner="d", side=M.SHORT, q=M.LOT + 1)
    for k in range(1, m.n + 1):
        m.sync(m.ts(k * 100 + 30))
        for pid in range(4):
            m.op(op="claim", id=pid)
    m.drain()
    return m


def clock_script(m: Month, xs: list[int]):
    """Same script in day units for every clock (ex7)."""
    m.post_days(xs, delay_pct=[((i * 37) % 4) * 25 for i in range(len(xs))])  # exact on 24 s days
    m.start()
    m.op(op="mint", owner="a", q=50 * M.U)
    m.op(op="mint", owner="b", q=20 * M.U)
    m.op(op="stream", owner="a", side=M.LONG, q=10 * M.U)
    m.op(op="stream", owner="b", side=M.SHORT, q=5 * M.U)
    k = 0
    step = 0
    while m.sim.st.k < m.n:
        step += 1
        t = 25 * ((step * 3) % 4 + 4)  # 1.00 .. 1.75 days per step, exact on every clock
        k += t
        m.sync(m.ts(k), max_days=3 if step % 4 == 0 else 255)
        for pid in sorted(m.sim.pos):
            if not m.sim.pos[pid]["closed"]:
                m.op(op="claim", id=pid)
        if step == 5:
            m.op(op="stream", owner="a", side=M.SHORT, q=7 * M.U)
            m.op(op="unstream", id=0)
        if step == 9:
            m.op(op="redeem", owner="b", q=2 * M.U)
            m.op(op="stream", owner="a", side=M.LONG, q=10 * M.U)
    m.drain()


def months_ex7() -> list[Month]:
    sum5 = 5 * 2_850_000
    xs = [2_850_000 + 10_000 * (((i * 29) % 41) - 20) * 3 for i in range(31)]
    xs[3] = 9_990_000  # above cap
    xs[17] = 200_000  # below floor
    clocks = [
        ("ex7_clock_production", REAL),
        ("ex7_clock_demo", (1_796_000_000, M.first_day_of(JAN27) - 3, 600)),
        ("ex7_clock_fast", (1_800_000_000, M.first_day_of(JAN27) - 1, 24)),
    ]
    out = []
    for name, clk in clocks:
        m = Month(name, JAN27, clk, sum5=sum5)
        clock_script(m, xs)
        out.append(m)

    def strip(ops):
        res = []
        for o in ops:
            op = {k: v for k, v in o["op"].items() if k != "now"}
            res.append((json.dumps(op, sort_keys=True), json.dumps(o["expect"], sort_keys=True)))
        return res

    base = strip(out[0].ops)
    for m in out[1:]:
        assert strip(m.ops) == base, "clock independence broken"
    return out


def month_sixteen() -> Month:
    """30-day month, 16 positions opened at different k (8 long, 8 short), claimed daily."""
    sum5 = 2_100_000 + 2_150_000 + 2_200_000 + 2_050_000 + 2_250_000
    m = Month("sixteen_positions_nov27", NOV27, REAL, sum5=sum5, x0=2_250_000)
    assert m.n == 30 and (m.floor, m.cap) == (1_050_000, 4_300_000)
    xs = [2_000_000 + 10_000 * ((i * 23) % 51) for i in range(m.n)]
    xs[9] = 5_000_000
    xs[21] = 900_000
    m.post_days(xs, delay_pct=10)
    m.start()
    owners = [f"o{i:02d}" for i in range(16)]
    open_k = {i: (i * 29) // 15 for i in range(16)}
    qs = {i: (i + 1) * 25 * M.TRADE_LOT for i in range(16)}
    for i, o in enumerate(owners):
        m.op(op="mint", owner=o, q=qs[i])
    total_minted = m.sim.ledger
    for day in range(m.n + 1):
        if day > 0:
            m.sync(m.ts(day * 100 + 40))
        for i, o in enumerate(owners):
            if open_k[i] == m.sim.st.k and day == m.sim.st.k:
                m.op(op="stream", owner=o, side=M.LONG if i % 2 == 0 else M.SHORT, q=qs[i])
        for pid in sorted(m.sim.pos):
            if not m.sim.pos[pid]["closed"]:
                m.op(op="claim", id=pid)
    assert len(m.sim.pos) == 16
    m.drain()
    paid_out = sum(o["expect"].get("amount", 0) + o["expect"].get("paid", 0) for o in m.ops
                   if o["op"]["op"] in ("claim", "settle", "stream") and "error" not in o["expect"])
    assert paid_out + m.sim.ledger == total_minted, "sum of payouts + dust == minted"
    return m


def month_forced() -> Month:
    m = Month("forced_ring_overrun_jan27", JAN27, REAL, sum5=5 * 4_200_000)
    total_days = m.n + 100
    xs = [4_200_000 + 10_000 * ((i * 31) % 37 - 18) for i in range(total_days)]
    m.post_days(xs, delay_pct=20)
    m.start()
    m.op(op="mint", owner="a", q=5 * M.U)
    m.op(op="stream", owner="a", side=M.LONG, q=2 * M.U)
    m.op(op="stream", owner="a", side=M.SHORT, q=M.U)
    # day 0 ended but its fix is not posted yet: nothing applies
    m.sync(m.ts(110))
    assert m.sim.st.k == 0
    m.sync(m.ts(15 * 100 + 50))
    assert m.sim.st.k == 15
    # nobody syncs until 80 days after the month (ring is 96 days): early days are overwritten in the ring
    m.sync(m.ts((m.n + 90) * 100), max_days=10)
    m.sync(m.ts((m.n + 90) * 100))
    forced = [a for o in m.ops if o["op"]["op"] == "sync" for a in o["expect"]["applied"] if a["forced"]]
    real_late = [a for o in m.ops[-1:] for a in o["expect"]["applied"] if not a["forced"]]
    assert forced and real_late, "forced and real days both present"
    m.op(op="claim", id=0)
    m.op(op="claim", id=1)
    m.drain()
    return m


def month_random(rng: random.Random, idx: int) -> Month:
    month = M.month_index(rng.randint(2026, 2034), rng.randint(1, 12))
    r = rng.random()
    if r < 0.6:
        clk = REAL
    elif r < 0.85:
        clk = (rng.randint(1_790_000_000, 1_800_000_000), M.first_day_of(month) - rng.randint(0, 40), 600)
    else:
        clk = (rng.randint(1_790_000_000, 1_800_000_000), M.first_day_of(month) - rng.randint(0, 40), 24)
    if rng.random() < 0.9:
        mean = rng.randint(10, 2_000) * M.TICK
    else:
        mean = rng.randint(2_000, 100_000) * M.TICK
    vals = [max(M.P_MIN, min(M.P_MAX, mean + rng.randint(-30, 30) * M.TICK)) for _ in range(5)]
    sum5 = sum(vals)
    m = Month(f"random_{idx:03d}", month, clk, sum5=sum5, x0=vals[-1])
    forced_month = rng.random() < 0.15
    total_days = m.n + (104 if forced_month else 2)
    xs = []
    prev = vals[-1]
    for _ in range(total_days):
        u = rng.random()
        if u < 0.1:
            x = prev  # carried
        elif u < 0.2:
            x = rng.randint(M.P_MIN // M.TICK, max(M.P_MIN // M.TICK, m.floor // M.TICK)) * M.TICK
        elif u < 0.3:
            x = min(M.P_MAX, rng.randint(m.cap // M.TICK, m.cap // M.TICK * 2) * M.TICK)
        else:
            x = max(M.P_MIN, min(M.P_MAX, (mean * rng.randint(40, 180) // 100) // M.TICK * M.TICK))
        xs.append(x)
        prev = x
    m.post_days(xs, delay_pct=[rng.choice([0, 5, 30, 80, 150]) for _ in range(total_days)])
    m.start()
    owners = ["a", "b", "c", "d", "e"]
    lot = M.LOT if rng.random() < 0.8 else M.TRADE_LOT

    def rq(maxtok=40):
        return rng.randint(1, maxtok * M.U // lot) * lot

    for o in rng.sample(owners, rng.randint(1, 4)):
        m.op(op="mint", owner=o, q=rq())
    t = -rng.randint(0, 200)
    jumped = False
    guard = 0
    while m.sim.st.k < m.n:
        guard += 1
        assert guard < 500
        if forced_month and not jumped and m.sim.st.k >= m.n // 3 and rng.random() < 0.5:
            t = (m.n + rng.randint(98, 102)) * 100
            jumped = True
        else:
            t += rng.randint(20, 260)
        m.sync(m.ts(t), max_days=rng.choice([1, 2, 5, 31, 255]))
        for _ in range(rng.randint(0, 4)):
            u = rng.random()
            sim = m.sim
            o = rng.choice(owners)
            if u < 0.25:
                m.op(op="mint", owner=o, q=rq())
            elif u < 0.55:
                side = rng.choice([M.LONG, M.SHORT])
                b = sim.bal.get((o, side), 0)
                if b >= lot:
                    q = rng.randint(1, b // lot) * lot
                    m.op(op="stream", owner=o, side=side, q=q)
            elif u < 0.85:
                open_ids = [p for p, v in sim.pos.items() if not v["closed"]]
                if open_ids:
                    m.op(op="claim", id=rng.choice(open_ids))
            elif u < 0.93:
                open_ids = [p for p, v in sim.pos.items() if not v["closed"]]
                if open_ids:
                    m.op(op="unstream", id=rng.choice(open_ids))
            else:
                b = min(sim.bal.get((o, M.LONG), 0), sim.bal.get((o, M.SHORT), 0))
                if b >= lot:
                    m.op(op="redeem", owner=o, q=rng.randint(1, b // lot) * lot)
        if rng.random() < 0.05:
            m.op(op="settle", owner="a", side=M.LONG, q=M.LOT)  # MonthNotFinal (or final)
    if rng.random() < 0.3:
        m.op(op="stream", owner="a", side=M.LONG, q=M.LOT)  # MonthFinal or InsufficientFunds
    m.sync(m.ts(t + 500))  # no-op once final
    m.drain()
    return m


def gen_months() -> list:
    ms = [month_band_example(), month_ex4("above_cap"), month_ex4("below_floor"), month_dust(), month_sixteen(),
          month_forced()]
    ms += months_ex7()
    return [m.dump() for m in ms]


def gen_random(seed=20261205, count=200) -> list:
    rng = random.Random(seed)
    out = []
    forced = 0
    for i in range(count):
        m = month_random(rng, i)
        if any(a["forced"] for o in m.ops if o["op"]["op"] == "sync" for a in o["expect"].get("applied", [])):
            forced += 1
        out.append(m.dump())
    assert forced >= 10, forced
    return out


def build() -> dict[str, object]:
    return {
        "calendar.json": gen_calendar(random.Random(1)),
        "band.json": gen_band(random.Random(2)),
        "median.json": gen_median(random.Random(3)),
        "pure.json": gen_pure(random.Random(4)),
        "months.json": gen_months(),
        "random_months.json": gen_random(),
    }


def render(obj) -> str:
    return json.dumps(strint(obj), sort_keys=True, separators=(",", ":")) + "\n"


def main():
    check = "--check" in sys.argv
    files = build()
    os.makedirs(OUT, exist_ok=True)
    bad = []
    for name, obj in files.items():
        path = os.path.join(OUT, name)
        text = render(obj)
        if check:
            with open(path) as f:
                if f.read() != text:
                    bad.append(name)
        else:
            with open(path, "w") as f:
                f.write(text)
            print(f"wrote {os.path.relpath(path, ROOT)} ({len(text):,} bytes)")
    if bad:
        print("vectors differ from model:", ", ".join(bad))
        sys.exit(1)
    if check:
        print("vectors match the model")


if __name__ == "__main__":
    main()
