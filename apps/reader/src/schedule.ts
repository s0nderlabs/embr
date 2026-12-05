// Scheduler math (pure, unit-tested). All times are unix seconds, UTC.
//
// Hourly: one read of every cloud per UTC hour, at a random minute 1..30 of that hour. If the
// process (re)starts after minute 30 of an hour it has not read yet, it reads at once: a missed hour
// costs a reading (a cloud needs 12 of 24 to be FRESH), a late one costs nothing.
// Daily: at 00:30 UTC the job for day D-1 runs (or at once on a later start, if not done yet).
// Standby: the CRE post is awaited until 01:30 UTC; then the standby poster posts or carries.

export const HOUR = 3_600;
export const DAY = 86_400;
export const HOURLY_MIN_MINUTE = 1;
export const HOURLY_MAX_MINUTE = 30;

export const hourStart = (t: number): number => Math.floor(t / HOUR) * HOUR;
export const dayStart = (t: number): number => Math.floor(t / DAY) * DAY;
export const dayIdOfTs = (t: number): number => Math.floor(t / DAY);

/** random minute in [1, 30]; rng returns [0, 1) */
export function pickMinute(rng: () => number = Math.random): number {
  const span = HOURLY_MAX_MINUTE - HOURLY_MIN_MINUTE + 1;
  const m = HOURLY_MIN_MINUTE + Math.floor(rng() * span);
  return Math.min(HOURLY_MAX_MINUTE, Math.max(HOURLY_MIN_MINUTE, m));
}

/** planned run time inside the hour starting at `hour` */
export const plannedAt = (hour: number, minute: number): number => hour + minute * 60;

/**
 * When should the hour containing `now` be read, given it has (not) been read already?
 * Returns null when this hour is done.
 */
export function hourlyDue(now: number, readThisHour: boolean, minute: number): number | null {
  if (readThisHour) return null;
  const h = hourStart(now);
  const at = plannedAt(h, minute);
  // late start (after the planned minute): read now
  return Math.max(at, now);
}

/** daily job time for the job of day `dayId - 1` (run on day `dayId`) */
export const dailyAt = (dayId: number, atMin = 30): number => dayId * DAY + atMin * 60;

/** standby deadline for posting day `fixDay` (minutes after the start of fixDay + 1) */
export const standbyDeadline = (fixDay: number, atMin = 90): number => (fixDay + 1) * DAY + atMin * 60;

/**
 * Which day should the daily job handle now? The last finished UTC day, once its job time has
 * passed, and only if not done yet. Returns null when nothing is due.
 */
export function dailyDue(now: number, lastDoneDay: number | null, atMin = 30): number | null {
  const today = dayIdOfTs(now);
  const fixDay = today - 1;
  if (now < dailyAt(today, atMin)) return null;
  if (lastDoneDay !== null && lastDoneDay >= fixDay) return null;
  return fixDay;
}

/** ms to sleep until `at` (never negative, capped so the loop stays responsive) */
export const sleepMs = (now: number, at: number, capMs = 30_000): number => Math.max(0, Math.min(capMs, (at - now) * 1000));
