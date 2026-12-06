// Activity wording shared by the live relay (live/ingest.ts) and the mock engine, so the two never drift.

/** Plain words for an unstream: the payouts already received go back to the vault from the wallet. */
export function unstreamSummary(hours: string, label: string, repaid: string, money: (x: string) => string): string {
  return BigInt(repaid) > 0n
    ? `Ended the daily lock on ${hours} of ${label} and paid back the ${money(repaid)} it had paid you`
    : `Ended the daily lock on ${hours} of ${label}`;
}
