//! Hand-written Phoenix Legacy instruction encoders for the LiteSVM tests.
//! Mirrors packages/phoenix (TypeScript). Layouts are documented in docs/PHOENIX.md.
#![allow(dead_code)]
use anchor_lang::prelude::Pubkey;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};

pub const PHOENIX: Pubkey = phoenix_cpi::PHOENIX_ID;
pub const LOG_AUTH: Pubkey = phoenix_cpi::PHOENIX_LOG_AUTHORITY;
pub const TOKEN: Pubkey = anchor_spl::token::ID;
pub const SYSTEM: Pubkey = anchor_lang::system_program::ID;

/// 512 bids / 512 asks / 128 seats: header 576 + FIFOMarket 84_368.
pub const MARKET_SPACE: usize = 84_944;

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

pub fn initialize_market(market: &Pubkey, creator: &Pubkey, base_mint: &Pubkey, quote_mint: &Pubkey) -> Instruction {
    let mut d = vec![100u8];
    for v in [512u64, 512, 128, 1_000_000, 10_000, 100] {
        // bids, asks, seats, quote lots per quote unit, tick (quote lots per base unit), base lots per base unit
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
pub fn change_market_status(authority: &Pubkey, market: &Pubkey, status: u8, receiver: Option<&Pubkey>) -> Instruction {
    let mut accounts = vec![ro(PHOENIX), ro(LOG_AUTH), rw(*market), rw_s(*authority)];
    if let Some(r) = receiver {
        accounts.push(rw(*r));
    }
    Instruction { program_id: PHOENIX, accounts, data: vec![103, status] }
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

#[allow(clippy::too_many_arguments)]
pub fn evict_seat(
    authority: &Pubkey,
    market: &Pubkey,
    trader: &Pubkey,
    base_acct: &Pubkey,
    quote_acct: &Pubkey,
    base_mint: &Pubkey,
    quote_mint: &Pubkey,
) -> Instruction {
    Instruction {
        program_id: PHOENIX,
        accounts: vec![
            ro(PHOENIX),
            ro(LOG_AUTH),
            rw(*market),
            ro_s(*authority),
            ro(*trader),
            ro(seat(market, trader)),
            rw(*base_acct),
            rw(*quote_acct),
            rw(vault(market, base_mint)),
            rw(vault(market, quote_mint)),
            ro(TOKEN),
        ],
        data: vec![106],
    }
}

/// The 9-account trader template used by Swap, CancelAllOrders and WithdrawFunds.
fn trader_ix(tag_and_data: Vec<u8>, market: &Pubkey, trader: &Pubkey, base_acct: &Pubkey, quote_acct: &Pubkey, base_mint: &Pubkey, quote_mint: &Pubkey) -> Instruction {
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
        data: tag_and_data,
    }
}

pub fn cancel_all_orders(market: &Pubkey, trader: &Pubkey, base_acct: &Pubkey, quote_acct: &Pubkey, base_mint: &Pubkey, quote_mint: &Pubkey) -> Instruction {
    trader_ix(vec![6], market, trader, base_acct, quote_acct, base_mint, quote_mint)
}

pub fn withdraw_all(market: &Pubkey, trader: &Pubkey, base_acct: &Pubkey, quote_acct: &Pubkey, base_mint: &Pubkey, quote_mint: &Pubkey) -> Instruction {
    trader_ix(vec![12, 0, 0], market, trader, base_acct, quote_acct, base_mint, quote_mint)
}

/// A user-signed IOC swap (no program in between), for comparison with the CPI path.
#[allow(clippy::too_many_arguments)]
pub fn swap_ioc(market: &Pubkey, trader: &Pubkey, base_acct: &Pubkey, quote_acct: &Pubkey, base_mint: &Pubkey, quote_mint: &Pubkey, side: u8, price_in_ticks: u64, num_base_lots: u64) -> Instruction {
    trader_ix(phoenix_cpi::ioc_swap_data(side, price_in_ticks, num_base_lots), market, trader, base_acct, quote_acct, base_mint, quote_mint)
}

/// PlaceMultiplePostOnlyOrders with (price_in_ticks, base_lots) pairs, no expiry,
/// client_order_id None, behaviour FailOnInsufficientFundsAndFailOnCross (1).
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
