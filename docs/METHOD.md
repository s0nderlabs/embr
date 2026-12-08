# How embr's daily GPU price is made

Method `embr-method/1`

method_hash `3d79b19f89a94d2b40d6e5294d7806bb93295dc92ae669807d7d56005f5e8fbb`

The hash is sha256 of the method object written as canonical JSON (keys sorted, no spaces, ASCII only). Anyone can recompute it with `bun run scripts/method.ts --json` in `packages/sources`. Any change to a cloud, a GPU panel, a rule, a constant or a parser version makes a new method with a new hash. The hash is stored on-chain in each price index and inside every daily evidence file.

## What the price is

One number per GPU per UTC day: what renting one GPU for one hour costs, on demand, at well-known clouds, in US dollars. It is the middle (median) of the clouds' own posted list prices. Nothing is estimated, surveyed or bought from a data vendor.

## Where the numbers come from

Six clouds, each read from its own public pricing page:

| Cloud | Page | What is read |
|---|---|---|
| Verda | api.verda.com/v1/instance-types | the JSON row whose model is the GPU; the 8-GPU row, else the 1-GPU row; hourly price / GPUs |
| Nebius | docs.nebius.com/compute/resources/pricing.md | the USD table of the GPU's section; the on-demand row (spot "Preemptible" rows skipped); when the table lists dated prices, the one in force at the time of reading |
| Lambda | lambda.ai/pricing | the instances table, 8x tab ("NVIDIA HGX" row), else the 1x tab; already per GPU-hour |
| CoreWeave | coreweave.com/pricing | the GPU instances table (North America when regions are shown); "NVIDIA HGX" row; on-demand instance price / GPU count |
| Civo | civo.com/pricing | the GPU's table; the 8x row, else the 1x row; on-demand hourly price / GPU count; "N/A" means it cannot be rented |
| Hyperstack | hyperstack.cloud/gpu-pricing | the "On-Demand GPU Pricing" card only (never reserved or spot) |

Which clouds count for which GPU:

- **H100**: Verda, Nebius, Lambda, CoreWeave, Civo, Hyperstack (six)
- **H200**: Verda, Nebius, CoreWeave, Civo, Hyperstack (five; Lambda does not offer H200)
- **B200**: Verda, Nebius, Lambda, CoreWeave, Civo, Hyperstack (Civo shows B200 as N/A today, so five count; Civo joins on its own if it ever posts a price)

Never used: Runpod, CCIR and Crusoe (refused), Ornn and other price trackers (shown beside the index at most, never an input), clouds that price in euros.

Every price is turned into a whole number of micro-dollars (1 dollar = 1,000,000) with exact integer math, divided by the GPU count and rounded to a whole cent, half up. A price below $0.10 or above $1,000 per GPU-hour is rejected.

## How a reader can fail (and what happens)

Each page read gives one of these answers per GPU:

- **OK**: a price was read.
- **NO_ROW**: the page has no row for that GPU.
- **NOT_RENTABLE**: the row says N/A.
- **LAYOUT_CHANGED**: the page no longer looks the way the reader knows. The reader refuses rather than guess (for example, a renamed row is never silently replaced by another row).
- **BAD_VALUE**: the price cannot be read or is out of range.
- **FETCH_FAILED**: the page did not arrive (network error, timeout, error status) or something else arrived instead (for example a domain parking page).

Only OK readings count. Anything else simply means that cloud did not read that hour.

## The daily price, step by step

1. **Read every hour.** Each cloud page is fetched once per UTC hour with one plain GET (user agent `embr-reader/0.1 (+https://embr.s0nderlabs.com)`, 40 second timeout, one retry). The reading belongs to the UTC hour and UTC day it was fetched in. If an hour has more than one reading, the first OK one counts.
2. **Each cloud's day price.** A cloud with at least **12 OK hourly readings** in the UTC day gets a day price: the average of those readings, rounded down to a micro-dollar, then to a cent (half up). The cloud is **FRESH** that day.
3. **Holding a missing cloud.** A cloud with fewer than 12 readings keeps its last day price for up to **5 days** (**HELD**). After that it is **OUT** until it reads again.
4. **The median.** Take every FRESH and HELD cloud's value. Sort them. With an odd count, take the middle one; with an even count, take the two middle ones, average them and round down to a micro-dollar. Round to a cent, half up. That is the day's price. The on-chain program receives the list of cloud values and takes the same median itself, so it can never post a value the list does not support.
5. **Status.** Status comes from the number of FRESH clouds only (HELD values count in the median, never in the status). **FULL** when at least 5 clouds are FRESH, **DEGRADED** when 3 or 4 are. With fewer than 3 FRESH clouds the day is not priced: the previous day's price is carried forward and marked as carried. Along with the values the program receives a held mask (bit i set means value i is a HELD value, at most 16 values), counts the FRESH values as the number of values minus the HELD ones, and sets the status from that count with the same thresholds. So the status on-chain always matches the status in the evidence file.

## Proof

For every GPU and day an evidence file is published: every hourly reading (time, page address, sha256 of the exact page bytes, reader version, answer, value), each cloud's day price and whether it was FRESH, HELD or OUT, the list of values with its held mask, the median and the status. The file is canonical JSON, and its sha256 (the evidence hash) is posted on-chain with the price. Anyone can download the file, check its hash, and redo the median.

The pages themselves are not republished (they belong to the clouds). The sha256 of each page lets anyone who saved the same page check that the reading matches it.

## History before launch

The chart's history from Oct 1 to Nov 19 2026 comes from pages archived every hour at the time, re-read with these same readers and recomputed with this same method. Those days are marked "seeded". They are shown for context only and were never posted on-chain. There is no history from Nov 20 to Dec 5 2026 (nothing was archived then; the live on-chain index starts on Dec 6).

## Known facts worth stating

- Verda changes its posted on-demand price almost every day (up on 39 of 50 consecutive days between Sep 30 and Nov 19, never down; usually between 06:00 and 09:00 UTC). Its own pricing page shows the same number as its pay-as-you-go on-demand price, so it is a posted list price that is repriced often. It counts like any other cloud under this method.
- Most other clouds change rarely. A flat line for days is normal and is not a reader fault.
- A cloud's change of page layout is caught by its reader (LAYOUT_CHANGED), not guessed around. Fixing a reader means a new reader version, a new method and a new method hash.
