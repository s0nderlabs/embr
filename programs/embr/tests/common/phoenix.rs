//! Phoenix Legacy instruction encoders for the LiteSVM trading tests (layouts in
//! docs/PHOENIX.md sections 3 and 4; the TypeScript twin is packages/phoenix). The program
//! itself is the real binary dumped from devnet into tests/fixtures/phoenix.so by
//! tests/fixtures/fetch-phoenix.sh (git-ignored, read at run time so other test crates build
//! without it).
#![allow(dead_code)]
use anchor_lang::solana_program::{
    instruction::{AccountMeta, Instruction},
    pubkey::Pubkey,
};
use embr::constants::{PHOENIX_LOG_AUTHORITY, PHOENIX_PROGRAM_ID};

pub const PHOENIX: Pubkey = PHOENIX_PROGRAM_ID;
pub const LOG_AUTH: Pubkey = PHOENIX_LOG_AUTHORITY;
pub const TOKEN: Pubkey = anchor_spl::token::ID;
pub const SYSTEM: Pubkey = anchor_lang::system_program::ID;

/// 512 bids / 512 asks / 128 seats: header 576 + FIFOMarket 84_368.
pub const MARKET_SPACE: usize = 84_944;

/// The Phoenix binary, or a panic that says how to fetch it.
pub fn phoenix_so() -> Vec<u8> {
    let p = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/phoenix.so");
    std::fs::read(p).unwrap_or_else(|_| panic!("{p} missing: run programs/embr/tests/fixtures/fetch-phoenix.sh"))
}

pub fn vault(market: &Pubkey, mint: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"vault", market.as_ref(), mint.as_ref()], &PHOENIX).0
}

pub fn seat(market: &Pubkey, trader: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"seat", market.as_ref(), trader.as_ref()], &PHOENIX).0
}

fn ro(k: Pubkey) -> AccountMeta {
    AccountMeta::new_readonly(k, false)
}
fn rw(k: Pubkey) -> AccountMeta {
    AccountMeta::new(k, false)
}
fn ro_s(k: Pubkey) -> AccountMeta {
    AccountMeta::new_readonly(k, true)
}
fn rw_s(k: Pubkey) -> AccountMeta {
    AccountMeta::new(k, true)
}

/// InitializeMarket (tag 100) with the embr convention (DESIGN 8). The market account must
/// already exist (MARKET_SPACE bytes, owned by Phoenix).
pub fn initialize_market(market: &Pubkey, creator: &Pubkey, base_mint: &Pubkey, quote_mint: &Pubkey) -> Instruction {
    let mut d = vec![100u8];
    // bids, asks, seats, quote lots per quote unit, tick (quote lots per base unit), base lots per base unit
    for v in [512u64, 512, 128, 1_000_000, 10_000, 100] {
        d.extend_from_slice(&v.to_le_bytes());
    }
    d.extend_from_slice(&0u16.to_le_bytes()); // taker fee bps
    d.extend_from_slice(creator.as_ref()); // fee collector
    d.push(0); // raw_base_units_per_base_unit: None
    Instruction {
        program_id: PHOENIX,
        accounts: vec![
            ro(PHOENIX),
            ro(LOG_AUTH),
            rw(*market),
            rw_s(*creator),
            ro(*base_mint),
            ro(*quote_mint),
            rw(vault(market, base_mint)),
            rw(vault(market, quote_mint)),
            ro(SYSTEM),
            ro(TOKEN),
        ],
        data: d,
    }
}

/// status: 0 Uninitialized, 1 Active, 2 PostOnly, 3 Paused, 4 Closed, 5 Tombstoned
pub fn change_market_status(authority: &Pubkey, market: &Pubkey, status: u8) -> Instruction {
    Instruction {
        program_id: PHOENIX,
        accounts: vec![ro(PHOENIX), ro(LOG_AUTH), rw(*market), rw_s(*authority)],
        data: vec![103, status],
    }
}

pub fn request_seat_authorized(authority: &Pubkey, payer: &Pubkey, market: &Pubkey, trader: &Pubkey) -> Instruction {
    Instruction {
        program_id: PHOENIX,
        accounts: vec![
            ro(PHOENIX),
            ro(LOG_AUTH),
            rw(*market),
            ro_s(*authority),
            rw_s(*payer),
            ro(*trader),
            rw(seat(market, trader)),
            ro(SYSTEM),
        ],
        data: vec![105],
    }
}

/// status: 0 NotApproved, 1 Approved, 2 Retired
pub fn change_seat_status(authority: &Pubkey, market: &Pubkey, trader: &Pubkey, status: u8) -> Instruction {
    Instruction {
        program_id: PHOENIX,
        accounts: vec![ro(PHOENIX), ro(LOG_AUTH), rw(*market), ro_s(*authority), rw(seat(market, trader))],
        data: vec![104, status],
    }
}

/// PlaceMultiplePostOnlyOrders (tag 16) with (price_in_ticks, base_lots) pairs, no expiry,
/// client_order_id None, FailOnInsufficientFundsAndFailOnCross.
#[allow(clippy::too_many_arguments)]
pub fn place_multiple_post_only(
    market: &Pubkey,
    trader: &Pubkey,
    base_acct: &Pubkey,
    quote_acct: &Pubkey,
    base_mint: &Pubkey,
    quote_mint: &Pubkey,
    bids: &[(u64, u64)],
    asks: &[(u64, u64)],
) -> Instruction {
    let mut d = vec![16u8];
    for list in [bids, asks] {
        d.extend_from_slice(&(list.len() as u32).to_le_bytes());
        for (p, s) in list {
            d.extend_from_slice(&p.to_le_bytes());
            d.extend_from_slice(&s.to_le_bytes());
            d.push(0); // last_valid_slot None
            d.push(0); // last_valid_unix_timestamp None
        }
    }
    d.push(0); // client_order_id None
    d.push(1); // FailOnInsufficientFundsAndFailOnCross
    Instruction {
        program_id: PHOENIX,
        accounts: vec![
            ro(PHOENIX),
            ro(LOG_AUTH),
            rw(*market),
            ro_s(*trader),
            ro(seat(market, trader)),
            rw(*base_acct),
            rw(*quote_acct),
            rw(vault(market, base_mint)),
            rw(vault(market, quote_mint)),
            ro(TOKEN),
        ],
        data: d,
    }
}

/// CancelAllOrders (tag 6), trader template.
pub fn cancel_all_orders(market: &Pubkey, trader: &Pubkey, base_acct: &Pubkey, quote_acct: &Pubkey, base_mint: &Pubkey, quote_mint: &Pubkey) -> Instruction {
    Instruction {
        program_id: PHOENIX,
        accounts: vec![
            ro(PHOENIX),
            ro(LOG_AUTH),
            rw(*market),
            ro_s(*trader),
            rw(*base_acct),
            rw(*quote_acct),
            rw(vault(market, base_mint)),
            rw(vault(market, quote_mint)),
            ro(TOKEN),
        ],
        data: vec![6],
    }
}
