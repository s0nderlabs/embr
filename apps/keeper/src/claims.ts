// Crank selection (pure): which open positions are worth a claim, largest first, in batches.
import { math } from "@embr/client";

export interface PositionView {
  address: string;
  side: number;
  q: bigint;
  paid: bigint;
  payee: string;
  closed: boolean;
}

export interface ClaimPick extends PositionView {
  claimable: bigint;
}

/** Claimable = owed(side, q) at the synced state minus paid; keep those >= minClaim, largest first. */
export function pickClaims(positions: PositionView[], st: math.SeriesMath, minClaim: bigint): ClaimPick[] {
  const out: ClaimPick[] = [];
  for (const p of positions) {
    if (p.closed) continue;
    let c: bigint;
    try {
      c = math.claimable(st, p.side, p.q, p.paid);
    } catch {
      continue;
    }
    // a final month closes positions on claim even with nothing left to pay: crank those too
    const finalClose = st.k === st.n;
    if (c >= minClaim || (finalClose && c >= 0n)) out.push({ ...p, claimable: c });
  }
  out.sort((a, b) => (a.claimable > b.claimable ? -1 : a.claimable < b.claimable ? 1 : a.address < b.address ? -1 : 1));
  return out;
}

export function chunk<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += Math.max(1, n)) out.push(xs.slice(i, i + Math.max(1, n)));
  return out;
}
