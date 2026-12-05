"""embr reference model: plain Python integers, written fresh from docs/DESIGN.md sections 1 to 3.

This file is the independent oracle for the Rust crate `crates/embr-math` and the TypeScript
mirror `packages/client/src/math.ts`. It deliberately uses different machinery where it can:
the calendar is built on the standard library `datetime`, shifted by whole 400-year Gregorian
cycles so it covers the same |year| <= 1e9 range as the ports (the Rust and TS ports use the
days-from-civil arithmetic), and every quantity is an unbounded Python int checked against the
u32 / u64 limits the program stores.

Error codes are strings that match the program's error names (DESIGN section 7) plus `BadDate`
(calendar input that is not a real date or lies before 1970-01-01) and the ledger-sim only codes
`PositionClosed`, `InsufficientFunds`.
"""

from __future__ import annotations

import datetime as _dt

# ---------------------------------------------------------------------------------------------
# 1. Units and constants
# ---------------------------------------------------------------------------------------------

U = 1_000_000
LOT = 100
TRADE_LOT = 10_000
TICK = 10_000
GRID = 50_000
P_MIN = 100_000
P_MAX = 1_000_000_000
MAX_Q = 1_000_000_000_000
RING = 96
MAX_VALUES = 16

U32_MAX = 2**32 - 1
U64_MAX = 2**64 - 1
I64_MIN = -(2**63)
I64_MAX = 2**63 - 1

LONG = 0
SHORT = 1

FULL = 0
DEGRADED = 1
DEMO = 2
CARRIED = 3


class MathError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def _u64(v: int) -> int:
    if v < 0 or v > U64_MAX:
        raise MathError("MathOverflow")
    return v


def _u32(v: int) -> int:
    if v < 0 or v > U32_MAX:
        raise MathError("MathOverflow")
    return v


def _i64(v: int) -> int:
    if v < I64_MIN or v > I64_MAX:
        raise MathError("MathOverflow")
    return v


# ---------------------------------------------------------------------------------------------
# 2. Calendar (datetime based, proleptic Gregorian)
# ---------------------------------------------------------------------------------------------
#
# `datetime` only knows years 1..9999. The Gregorian calendar repeats exactly every 400 years
# (146_097 days), so any year is mapped into 2000..2399 by whole cycles, computed there, and the
# cycles are added back. Same limits as the ports: |year| <= 1e9, |day id| <= 2^40.

_EPOCH = _dt.date(1970, 1, 1)
_BASE = _dt.date(2000, 1, 1)
_BASE_DAY = (_BASE - _EPOCH).days
_CYCLE_YEARS = 400
_CYCLE_DAYS = 146_097
MAX_ABS_YEAR = 1_000_000_000
MAX_ABS_DAY = 2**40


def _date(y: int, m: int, d: int) -> tuple[_dt.date, int]:
    """(date in 2000..2399 with the same calendar position, number of 400-year cycles shifted)."""
    cycles, r = divmod(y - _BASE.year, _CYCLE_YEARS)
    try:
        return _dt.date(_BASE.year + r, m, d), cycles
    except (ValueError, OverflowError, TypeError):
        raise MathError("BadDate")


def days_from_civil(y: int, m: int, d: int) -> int:
    """Days since 1970-01-01 (may be negative). BadDate for an impossible date or |y| > 1e9."""
    if abs(y) > MAX_ABS_YEAR:
        raise MathError("BadDate")
    dd, cycles = _date(y, m, d)
    return (dd - _EPOCH).days + cycles * _CYCLE_DAYS


def civil_from_days(day: int) -> tuple[int, int, int]:
    """Civil (y, m, d) of a day id. BadDate if |day| > 2^40."""
    if abs(day) > MAX_ABS_DAY:
        raise MathError("BadDate")
    cycles, r = divmod(day - _BASE_DAY, _CYCLE_DAYS)
    dd = _BASE + _dt.timedelta(days=r)
    return dd.year + cycles * _CYCLE_YEARS, dd.month, dd.day


def month_index(y: int, mo: int) -> int:
    """y * 12 + (mo - 1); BadDate unless 1 <= mo <= 12, y >= 0 and the result fits a u32."""
    if mo < 1 or mo > 12 or y < 0:
        raise MathError("BadDate")
    m = y * 12 + (mo - 1)
    if m > U32_MAX:
        raise MathError("BadDate")
    return m


def first_day_of(m: int) -> int:
    """Day id of the first day of month index m (a u32); BadDate before 1970 or past u32."""
    if m < 0 or m > U32_MAX:
        raise MathError("BadDate")
    y, mo = divmod(m, 12)
    days = days_from_civil(y, mo + 1, 1)
    if days < 0 or days > U32_MAX:
        raise MathError("BadDate")
    return days


def days_in(m: int) -> int:
    y, mo = divmod(m, 12)
    start, _ = _date(y, mo + 1, 1)
    nxt = _dt.date(start.year + 1, 1, 1) if mo == 11 else _dt.date(start.year, mo + 2, 1)
    return (nxt - start).days


def month_of(day: int) -> int:
    y, mo, _ = civil_from_days(day)
    return y * 12 + (mo - 1)


def day_id(epoch_ts: int, epoch_day: int, day_secs: int, t: int) -> int:
    """epoch_day + floor((t - epoch_ts) / day_secs), as a u32."""
    if day_secs <= 0:
        raise MathError("MathOverflow")
    return _u32(epoch_day + (t - epoch_ts) // day_secs)


def day_start(epoch_ts: int, epoch_day: int, day_secs: int, d: int) -> int:
    return _i64(epoch_ts + (d - epoch_day) * day_secs)


# ---------------------------------------------------------------------------------------------
# 3. Band, median, series
# ---------------------------------------------------------------------------------------------


def band_from_sum5(sum5: int) -> tuple[int, int]:
    """(floor, cap) for the month. BadBand unless GRID <= F < C; MathOverflow if C > u32."""
    _u64(sum5)
    f = (sum5 // 500_000) * 50_000
    c = ((sum5 + 124_999) // 125_000) * 50_000
    if not (GRID <= f < c):
        raise MathError("BadBand")
    if c > U32_MAX:
        raise MathError("MathOverflow")
    return f, c


def cent_round(v: int) -> int:
    return (v + 5_000) // 10_000 * 10_000


def status_from_n(n: int) -> int:
    if n >= 5:
        return FULL
    if n >= 3:
        return DEGRADED
    return DEMO


def fix_value(values: list[int]) -> tuple[int, int, int]:
    """(value, status, n) of a posted fix. Count first, then each value in order: tick, range."""
    n = len(values)
    if n < 1 or n > MAX_VALUES:
        raise MathError("BadValueCount")
    for v in values:
        if v % TICK != 0:
            raise MathError("ValueOffTick")
        if v < P_MIN or v > P_MAX:
            raise MathError("ValueOutOfRange")
    s = sorted(values)
    if n % 2 == 1:
        med = s[n // 2]
    else:
        med = (s[n // 2 - 1] + s[n // 2]) // 2
    return cent_round(med), status_from_n(n), n


def clamp(x: int, f: int, c: int) -> int:
    return min(max(x, f), c)


def mint_cost(q: int, cap: int) -> int:
    return _u64(-((-q * cap) // U))


def redeem_value(q: int, cap: int) -> int:
    return _u64(q * cap // U)


def check_q(q: int) -> None:
    _u64(q)
    if q == 0:
        raise MathError("ZeroAmount")
    if q > MAX_Q:
        raise MathError("AmountTooLarge")
    if q % LOT != 0:
        raise MathError("NotLot")


class Series:
    """Series math state: n days, band (floor, cap), k applied, s = sum of clamped values."""

    def __init__(self, n: int, floor: int, cap: int, x0: int):
        if n < 1 or n > 31:
            raise MathError("BadDate")
        if not (GRID <= floor < cap):
            raise MathError("BadBand")
        self.n = n
        self.floor = floor
        self.cap = cap
        self.k = 0
        self.s = 0
        self.last_x = x0

    def copy(self) -> "Series":
        """Independent copy (sync works on one and writes back only on success)."""
        o = Series.__new__(Series)
        o.__dict__.update(self.__dict__)
        return o

    def apply(self, x: int) -> int:
        if self.k >= self.n:
            raise MathError("MonthFinal")
        c = clamp(x, self.floor, self.cap)
        s = _u64(self.s + c)
        self.s = s
        self.k += 1
        self.last_x = x
        return c

    def g_long(self) -> int:
        if self.k > self.n:
            raise MathError("MathOverflow")
        return self.s + (self.n - self.k) * self.floor

    def g_short(self) -> int:
        v = self.k * self.cap - self.s
        if v < 0:
            raise MathError("MathOverflow")
        return v

    def owed(self, side: int, q: int) -> int:
        g = self.g_long() if side == LONG else self.g_short()
        return _u64(q * g // (self.n * U))

    def settle(self, side: int, q: int) -> int:
        if self.k != self.n:
            raise MathError("MonthNotFinal")
        if side == LONG:
            num = self.s
        else:
            num = self.n * self.cap - self.s
            if num < 0:
                raise MathError("MathOverflow")
        return _u64(q * num // (self.n * U))

    def fair(self, x: int) -> int:
        if self.k > self.n:
            raise MathError("MathOverflow")
        return _u64((self.s + (self.n - self.k) * clamp(x, self.floor, self.cap)) // self.n)

    def cone(self) -> tuple[int, int]:
        if self.k > self.n:
            raise MathError("MathOverflow")
        lo = self.g_long() // self.n
        hi = (self.s + (self.n - self.k) * self.cap) // self.n
        return _u64(lo), _u64(hi)

    def cone_short(self) -> tuple[int, int]:
        """Short bounds [G_SHORT // N, (G_SHORT + (N - k) * (C - F)) // N]: the Short settles at
        (N * C - S_N) // N, which is not cap minus a Long bound when N does not divide S_N."""
        if self.k > self.n or self.cap < self.floor:
            raise MathError("MathOverflow")
        g = self.g_short()
        lo = g // self.n
        hi = (g + (self.n - self.k) * (self.cap - self.floor)) // self.n
        return _u64(lo), _u64(hi)


def sync(st: Series, start_day: int, start_ts: int, day_secs: int, now: int, max_days: int, ring) -> list[dict]:
    """Apply every ended day the ring can answer. ring(d) -> (slot_day, slot_value) of ring[d % 64].

    Returns the applied days as dicts {k (after apply), day, x, c, forced}. All or nothing: the
    loop runs on a copy and `st` is only updated when it finishes without an error. `end` is an
    unbounded int (the ports compute it in i128 / bigint), so it never overflows.
    """
    work = st.copy()
    applied: list[dict] = []
    while work.k < work.n and len(applied) < max_days:
        d = _u32(start_day + work.k)
        end = start_ts + (work.k + 1) * day_secs
        if now < end:
            break
        slot_day, slot_value = ring(d)
        if slot_day == d:
            x, forced = slot_value, False
        elif slot_day > d:
            x, forced = work.last_x, True
        else:
            break
        c = work.apply(x)
        applied.append({"k": work.k, "day": d, "x": x, "c": c, "forced": forced})
    st.__dict__.update(work.__dict__)
    return applied


# ---------------------------------------------------------------------------------------------
# Ledger simulator used by the vector generator (what one series account does to the vault)
# ---------------------------------------------------------------------------------------------


def ring_from_fixes(fixes: list[tuple[int, int, int]], now: int):
    """Ring view at time `now` of an index whose fixes are (day, value, posted_ts).

    Slot d % 64 holds the newest fix with that residue posted at or before now; an empty slot
    reads as (0, 0).
    """

    def look(d: int) -> tuple[int, int]:
        best = (0, 0)
        for day, value, posted in fixes:
            if posted <= now and day % RING == d % RING and day >= best[0]:
                best = (day, value)
        return best

    return look


PROBE_QS = [1, U, 123_456_789]


class Sim:
    def __init__(self, n, floor, cap, x0, start_day, start_ts, day_secs, fixes):
        self.st = Series(n, floor, cap, x0)
        self.start_day = start_day
        self.start_ts = start_ts
        self.day_secs = day_secs
        self.fixes = fixes
        self.ledger = 0
        self.bal: dict[tuple[str, int], int] = {}
        self.supply = [0, 0]
        self.pos: dict[int, dict] = {}
        self.next_id = 0
        self.payout_events = 0
        self.all_lot = True

    # token helpers
    def _burn(self, owner, side, q):
        b = self.bal.get((owner, side), 0)
        if b < q:
            raise MathError("InsufficientFunds")
        self.bal[(owner, side)] = b - q
        self.supply[side] -= q

    def _mint(self, owner, side, q):
        self.bal[(owner, side)] = self.bal.get((owner, side), 0) + q
        self.supply[side] += q

    def _pay(self, amount):
        if amount > self.ledger:
            raise MathError("InsufficientFunds")
        self.ledger -= amount

    def probes(self) -> dict:
        st = self.st
        lo, hi = st.cone()
        slo, shi = st.cone_short()
        return {
            "k": st.k,
            "s": st.s,
            "last_x": st.last_x,
            "g_long": st.g_long(),
            "g_short": st.g_short(),
            "fair": st.fair(st.last_x),
            "cone": [lo, hi],
            "cone_short": [slo, shi],
            "owed": [[q, st.owed(LONG, q), st.owed(SHORT, q)] for q in PROBE_QS],
        }

    def run(self, op: dict) -> dict:
        """Apply one op; return the expect dict. Errors leave state unchanged."""
        try:
            return self._run(op)
        except MathError as e:
            return {"error": e.code}

    def _run(self, op: dict) -> dict:
        st = self.st
        kind = op["op"]
        if kind == "mint":
            q = op["q"]
            if q % LOT:
                self.all_lot = False
            amt = mint_cost(q, st.cap)
            self.ledger += amt
            self._mint(op["owner"], LONG, q)
            self._mint(op["owner"], SHORT, q)
            return {"amount": amt, "ledger": self.ledger}
        if kind == "redeem":
            q, o = op["q"], op["owner"]
            if self.bal.get((o, LONG), 0) < q or self.bal.get((o, SHORT), 0) < q:
                raise MathError("InsufficientFunds")
            amt = redeem_value(q, st.cap)
            self._pay(amt)
            self._burn(o, LONG, q)
            self._burn(o, SHORT, q)
            self.payout_events += 1
            return {"amount": amt, "ledger": self.ledger}
        if kind == "stream":
            if st.k >= st.n:
                raise MathError("MonthFinal")
            q, o, side = op["q"], op["owner"], op["side"]
            if self.bal.get((o, side), 0) < q:
                raise MathError("InsufficientFunds")
            paid = st.owed(side, q)
            self._pay(paid)
            self._burn(o, side, q)
            pid = self.next_id
            self.next_id += 1
            self.pos[pid] = {"owner": o, "side": side, "q": q, "paid": paid, "closed": False}
            return {"id": pid, "paid": paid, "ledger": self.ledger}
        if kind == "claim":
            p = self.pos.get(op["id"])
            if p is None or p["closed"]:
                raise MathError("PositionClosed")
            owed = st.owed(p["side"], p["q"])
            amt = owed - p["paid"]
            if amt < 0:
                raise AssertionError("owed went down")
            self._pay(amt)
            p["paid"] = owed
            if st.k == st.n:
                p["closed"] = True
                self.payout_events += 1
            return {"amount": amt, "owed": owed, "closed": p["closed"], "ledger": self.ledger}
        if kind == "unstream":
            p = self.pos.get(op["id"])
            if p is None or p["closed"]:
                raise MathError("PositionClosed")
            self.ledger += p["paid"]
            repaid = p["paid"]
            p["closed"] = True
            p["unstreamed"] = True
            self._mint(p["owner"], p["side"], p["q"])
            return {"repaid": repaid, "ledger": self.ledger}
        if kind == "settle":
            if st.k != st.n:
                raise MathError("MonthNotFinal")
            q, o, side = op["q"], op["owner"], op["side"]
            if self.bal.get((o, side), 0) < q:
                raise MathError("InsufficientFunds")
            amt = st.settle(side, q)
            self._pay(amt)
            self._burn(o, side, q)
            self.payout_events += 1
            return {"amount": amt, "ledger": self.ledger}
        if kind == "sync":
            ring = ring_from_fixes(self.fixes, op["now"])
            applied = sync(st, self.start_day, self.start_ts, self.day_secs, op["now"], op["max_days"], ring)
            out = {"applied": applied}
            out.update(self.probes())
            return out
        raise ValueError(kind)

    # invariants, asserted by the generator after every op
    def tpos(self, side):
        return sum(p["q"] for p in self.pos.values() if not p["closed"] and p["side"] == side)

    def check_invariants(self):
        st = self.st
        assert self.ledger >= 0
        for p in self.pos.values():
            if not p["closed"]:
                assert p["paid"] <= st.owed(p["side"], p["q"]), "I1b overpaid"
        if st.k < st.n:
            tl, ts = self.tpos(LONG), self.tpos(SHORT)
            assert self.supply[LONG] + tl == self.supply[SHORT] + ts, "I3 pair conservation"
            paid_open = sum(p["paid"] for p in self.pos.values() if not p["closed"])
            lhs = self.ledger * U
            rhs = (self.supply[LONG] + tl) * st.cap - U * paid_open
            if self.all_lot:
                assert lhs == rhs, ("I2 ledger identity", lhs, rhs)
            else:
                assert lhs >= rhs, ("I2 ledger cover", lhs, rhs)
