//! Prints a JSON map {case: instruction} using the phoenix-v1 0.2.4 builders,
//! with fixed keys, for packages/phoenix/test/fixtures/oracle.json.
use phoenix::program::instruction_builders::*;
use phoenix::program::new_order::{CondensedOrder, FailedMultipleLimitOrderBehavior, MultipleOrderPacket};
use phoenix::program::status::{MarketStatus, SeatApprovalStatus};
use phoenix::program::{get_seat_address, get_vault_address, MarketSizeParams};
use phoenix::quantities::{BaseLots, QuoteLots, Ticks, WrapperU64};
use phoenix::state::{OrderPacket, SelfTradeBehavior, Side};
use serde_json::{json, Map, Value};
use solana_program::instruction::Instruction;
use solana_program::pubkey::Pubkey;
use std::str::FromStr;

fn pk(s: &str) -> Pubkey {
    Pubkey::from_str(s).unwrap()
}

fn ix_json(ix: &Instruction) -> Value {
    json!({
        "program": ix.program_id.to_string(),
        "keys": ix.accounts.iter().map(|k| json!({"pubkey": k.pubkey.to_string(), "isSigner": k.is_signer, "isWritable": k.is_writable})).collect::<Vec<_>>(),
        "data": base64::Engine::encode(&base64::engine::general_purpose::STANDARD, &ix.data),
    })
}

fn ioc(side: Side, price: u64, lots: u64) -> OrderPacket {
    OrderPacket::ImmediateOrCancel {
        side,
        price_in_ticks: Some(Ticks::new(price)),
        num_base_lots: BaseLots::new(lots),
        num_quote_lots: QuoteLots::new(0),
        min_base_lots_to_fill: BaseLots::new(lots),
        min_quote_lots_to_fill: QuoteLots::new(0),
        self_trade_behavior: SelfTradeBehavior::Abort,
        match_limit: None,
        client_order_id: 0,
        use_only_deposited_funds: false,
        last_valid_slot: None,
        last_valid_unix_timestamp_in_seconds: None,
    }
}

fn main() {
    // Fixed, arbitrary keys (all valid base58 32-byte keys).
    let market = pk("EaRhxJPJ76Q6DmQqfoGFURp5UUsWu69VFz9fMim7iH9V");
    let authority = pk("Exbhf93oxME29ZxtgpVMyC9PHvTZ4dLnGi5uP5rgHer6");
    let trader = pk("9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin");
    let payer = pk("BPFLoaderUpgradeab1e11111111111111111111111");
    let base = pk("So11111111111111111111111111111111111111112");
    let quote = pk("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
    let base_acct = pk("SysvarRent111111111111111111111111111111111");
    let quote_acct = pk("SysvarC1ock11111111111111111111111111111111");

    let mut m = Map::new();
    let mut put = |name: &str, ix: Instruction| {
        m.insert(name.to_string(), ix_json(&ix));
    };

    let size = MarketSizeParams { bids_size: 512, asks_size: 512, num_seats: 128 };
    put("initializeMarket", create_initialize_market_instruction(&market, &base, &quote, &authority, size, 1_000_000, 100, 10_000, 0, &authority, None));
    let size2 = MarketSizeParams { bids_size: 1024, asks_size: 2048, num_seats: 4096 };
    put("initializeMarketOther", create_initialize_market_instruction(&market, &base, &quote, &authority, size2, 100_000, 1_000, 1, 5, &trader, Some(1000)));
    for (n, s) in [("Active", MarketStatus::Active), ("PostOnly", MarketStatus::PostOnly), ("Paused", MarketStatus::Paused), ("Closed", MarketStatus::Closed), ("Tombstoned", MarketStatus::Tombstoned)] {
        put(&format!("changeMarketStatus{n}"), create_change_market_status_instruction(&authority, &market, s));
    }
    put("requestSeatAuthorized", create_request_seat_authorized_instruction(&authority, &payer, &market, &trader));
    for (n, s) in [("NotApproved", SeatApprovalStatus::NotApproved), ("Approved", SeatApprovalStatus::Approved), ("Retired", SeatApprovalStatus::Retired)] {
        put(&format!("changeSeatStatus{n}"), create_change_seat_status_instruction(&authority, &market, &trader, s));
    }
    put("evictSeat", create_evict_seat_instruction(&authority, &market, &trader, &base, &quote));
    put("placeLimitOrderPostOnly", create_new_order_instruction(&market, &trader, &base, &quote, &OrderPacket::new_post_only_default(Side::Ask, 460, 1000)));
    put("placeLimitOrderLimit", create_new_order_instruction(&market, &trader, &base, &quote, &OrderPacket::new_limit_order_default(Side::Bid, 455, 250)));
    put("placeLimitOrderPostOnlyCustom", create_new_order_instruction_with_custom_token_accounts(&market, &trader, &base_acct, &quote_acct, &base, &quote,
        &OrderPacket::new_post_only(Side::Bid, 449, 7, 42, false, false)));
    put("placeMultiplePostOnly", create_new_multiple_order_instruction(&market, &trader, &base, &quote,
        &MultipleOrderPacket::new_default(vec![CondensedOrder::new_default(450, 1000), CondensedOrder::new_default(445, 500)], vec![CondensedOrder::new_default(460, 1000)])));
    put("placeMultiplePostOnlyAmend", create_new_multiple_order_instruction(&market, &trader, &base, &quote,
        &MultipleOrderPacket::new_with_failure_behavior(
            vec![CondensedOrder { price_in_ticks: 450, size_in_base_lots: 1, last_valid_slot: Some(123), last_valid_unix_timestamp_in_seconds: Some(1_765_000_000) }],
            vec![],
            Some(7),
            FailedMultipleLimitOrderBehavior::SkipOnInsufficientFundsAndAmendOnCross)));
    put("cancelAllOrders", create_cancel_all_orders_instruction(&market, &trader, &base, &quote));
    put("withdrawFunds", create_withdraw_funds_instruction(&market, &trader, &base, &quote));
    put("withdrawFundsCustom", create_withdraw_funds_with_custom_amounts_instruction(&market, &trader, &base, &quote, 300, 12_345));
    put("swapBuy", create_new_order_instruction(&market, &trader, &base, &quote, &ioc(Side::Bid, 465, 400)));
    put("swapSell", create_new_order_instruction_with_custom_token_accounts(&market, &trader, &base_acct, &quote_acct, &base, &quote, &ioc(Side::Ask, 440, 200)));

    let (bv, _) = get_vault_address(&market, &base);
    let (qv, _) = get_vault_address(&market, &quote);
    let (seat, _) = get_seat_address(&market, &trader);
    let out = json!({
        "keys": {"market": market.to_string(), "authority": authority.to_string(), "trader": trader.to_string(), "payer": payer.to_string(),
                 "base": base.to_string(), "quote": quote.to_string(), "baseAcct": base_acct.to_string(), "quoteAcct": quote_acct.to_string()},
        "pdas": {"baseVault": bv.to_string(), "quoteVault": qv.to_string(), "seat": seat.to_string(), "logAuthority": phoenix::phoenix_log_authority::id().to_string(),
                 "traderBaseAta": spl_associated_token_account_ata(&trader, &base), "traderQuoteAta": spl_associated_token_account_ata(&trader, &quote)},
        "ix": Value::Object(m),
    });
    println!("{}", serde_json::to_string_pretty(&out).unwrap());
}

fn spl_associated_token_account_ata(owner: &Pubkey, mint: &Pubkey) -> String {
    let ata_program = pk("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
    let token = pk("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
    Pubkey::find_program_address(&[owner.as_ref(), token.as_ref(), mint.as_ref()], &ata_program).0.to_string()
}
