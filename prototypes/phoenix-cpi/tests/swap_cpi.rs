//! LiteSVM: a PDA-signed Phoenix IOC swap from an Anchor 1.2.2 program.
//! Needs fixtures/phoenix.so (scripts/dump-phoenix.sh) and target/deploy/phoenix_cpi.so (cargo build-sbf).
mod common;

use anchor_lang::{
    prelude::Pubkey,
    solana_program::{instruction::Instruction, system_instruction},
    InstructionData, ToAccountMetas,
};
use anchor_spl::token::spl_token::instruction as tokenix;
use common::*;
use litesvm::LiteSVM;
use solana_keypair::Keypair;
use solana_message::{Message, VersionedMessage};
use solana_signer::Signer;
use solana_transaction::versioned::VersionedTransaction;

const U: u64 = 1_000_000;

struct World {
    svm: LiteSVM,
    admin: Keypair, // payer, mint authority, market authority
    maker: Keypair,
    base_mint: Pubkey,
    quote_mint: Pubkey,
    market: Pubkey,
    maker_base: Pubkey,
    maker_quote: Pubkey,
    exec: Pubkey,
    exec_usd: Pubkey,
    exec_tok: Pubkey,
}

fn send(svm: &mut LiteSVM, ixs: &[Instruction], signers: &[&Keypair]) -> Result<litesvm::types::TransactionMetadata, String> {
    let payer = signers[0].pubkey();
    let msg = Message::new_with_blockhash(ixs, Some(&payer), &svm.latest_blockhash());
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), signers).unwrap();
    let r = svm.send_transaction(tx).map_err(|e| format!("{:?}\n{}", e.err, e.meta.logs.join("\n")));
    svm.expire_blockhash();
    r
}

fn balance(svm: &LiteSVM, token_acct: &Pubkey) -> u64 {
    let a = svm.get_account(token_acct).expect("token account");
    u64::from_le_bytes(a.data[64..72].try_into().unwrap())
}

fn new_mint(svm: &mut LiteSVM, admin: &Keypair) -> Pubkey {
    let mint = Keypair::new();
    let rent = svm.minimum_balance_for_rent_exemption(82);
    let ixs = [
        system_instruction::create_account(&admin.pubkey(), &mint.pubkey(), rent, 82, &TOKEN),
        tokenix::initialize_mint2(&TOKEN, &mint.pubkey(), &admin.pubkey(), None, 6).unwrap(),
    ];
    send(svm, &ixs, &[admin, &mint]).unwrap();
    mint.pubkey()
}

fn new_token_account(svm: &mut LiteSVM, admin: &Keypair, mint: &Pubkey, owner: &Pubkey) -> Pubkey {
    let acct = Keypair::new();
    let rent = svm.minimum_balance_for_rent_exemption(165);
    let ixs = [
        system_instruction::create_account(&admin.pubkey(), &acct.pubkey(), rent, 165, &TOKEN),
        tokenix::initialize_account3(&TOKEN, &acct.pubkey(), mint, owner).unwrap(),
    ];
    send(svm, &ixs, &[admin, &acct]).unwrap();
    acct.pubkey()
}

fn mint_to(svm: &mut LiteSVM, admin: &Keypair, mint: &Pubkey, to: &Pubkey, amount: u64) {
    let ix = tokenix::mint_to(&TOKEN, mint, to, &admin.pubkey(), &[], amount).unwrap();
    send(svm, &[ix], &[admin]).unwrap();
}

/// Mints, a Phoenix market (embr convention), an approved maker seat, a resting
/// book (asks 10 @ $4.60 and 5 @ $4.70, bids 10 @ $4.50), and the Exec PDA accounts
/// funded with 100 tUSD.
fn world() -> World {
    let mut svm = LiteSVM::new();
    svm.add_program(PHOENIX, include_bytes!("../fixtures/phoenix.so")).unwrap();
    svm.add_program(phoenix_cpi::id(), include_bytes!("../target/deploy/phoenix_cpi.so")).unwrap();
    let admin = Keypair::new();
    let maker = Keypair::new();
    svm.airdrop(&admin.pubkey(), 10_000_000_000).unwrap();
    svm.airdrop(&maker.pubkey(), 1_000_000_000).unwrap();

    let base_mint = new_mint(&mut svm, &admin);
    let quote_mint = new_mint(&mut svm, &admin);

    let market_kp = Keypair::new();
    let market = market_kp.pubkey();
    let rent = svm.minimum_balance_for_rent_exemption(MARKET_SPACE);
    send(
        &mut svm,
        &[
            system_instruction::create_account(&admin.pubkey(), &market, rent, MARKET_SPACE as u64, &PHOENIX),
            initialize_market(&market, &admin.pubkey(), &base_mint, &quote_mint),
        ],
        &[&admin, &market_kp],
    )
    .unwrap();
    send(&mut svm, &[change_market_status(&admin.pubkey(), &market, 1, None)], &[&admin]).unwrap();
    send(
        &mut svm,
        &[
            request_seat_authorized(&admin.pubkey(), &admin.pubkey(), &market, &maker.pubkey()),
            change_seat_status(&admin.pubkey(), &market, &maker.pubkey(), 1),
        ],
        &[&admin],
    )
    .unwrap();

    let maker_base = new_token_account(&mut svm, &admin, &base_mint, &maker.pubkey());
    let maker_quote = new_token_account(&mut svm, &admin, &quote_mint, &maker.pubkey());
    mint_to(&mut svm, &admin, &base_mint, &maker_base, 100 * U);
    mint_to(&mut svm, &admin, &quote_mint, &maker_quote, 1_000 * U);
    send(
        &mut svm,
        &[place_multiple_post_only(
            &market,
            &maker.pubkey(),
            &maker_base,
            &maker_quote,
            &base_mint,
            &quote_mint,
            &[(450, 1_000)],
            &[(460, 1_000), (470, 500)],
        )],
        &[&maker],
    )
    .unwrap();

    let exec = Pubkey::find_program_address(&[b"exec"], &phoenix_cpi::id()).0;
    let exec_usd = Pubkey::find_program_address(&[b"exec_usd"], &phoenix_cpi::id()).0;
    let exec_tok = Pubkey::find_program_address(&[b"exec_tok", base_mint.as_ref()], &phoenix_cpi::id()).0;
    let init_usd = Instruction::new_with_bytes(
        phoenix_cpi::id(),
        &phoenix_cpi::instruction::InitExecUsd {}.data(),
        phoenix_cpi::accounts::InitExecUsd {
            rent_payer: admin.pubkey(),
            exec,
            usd_mint: quote_mint,
            exec_usd,
            token_program: TOKEN,
            system_program: SYSTEM,
        }
        .to_account_metas(None),
    );
    let init_tok = Instruction::new_with_bytes(
        phoenix_cpi::id(),
        &phoenix_cpi::instruction::InitExecTok {}.data(),
        phoenix_cpi::accounts::InitExecTok { rent_payer: admin.pubkey(), exec, mint: base_mint, exec_tok, token_program: TOKEN, system_program: SYSTEM }
            .to_account_metas(None),
    );
    send(&mut svm, &[init_usd, init_tok], &[&admin]).unwrap();
    mint_to(&mut svm, &admin, &quote_mint, &exec_usd, 100 * U);

    World { svm, admin, maker, base_mint, quote_mint, market, maker_base, maker_quote, exec, exec_usd, exec_tok }
}

fn cpi_swap(w: &World, side: u8, num_base_lots: u64, price_in_ticks: u64) -> Instruction {
    Instruction::new_with_bytes(
        phoenix_cpi::id(),
        &phoenix_cpi::instruction::Swap { side, num_base_lots, price_in_ticks }.data(),
        phoenix_cpi::accounts::PhoenixSwap {
            phoenix_program: PHOENIX,
            log_authority: LOG_AUTH,
            market: w.market,
            exec: w.exec,
            base_account: w.exec_tok,
            quote_account: w.exec_usd,
            base_vault: vault(&w.market, &w.base_mint),
            quote_vault: vault(&w.market, &w.quote_mint),
            token_program: TOKEN,
        }
        .to_account_metas(None),
    )
}

fn ret_pair(meta: &litesvm::types::TransactionMetadata) -> (u64, u64) {
    let d = &meta.return_data.data;
    (u64::from_le_bytes(d[..8].try_into().unwrap()), u64::from_le_bytes(d[8..16].try_into().unwrap()))
}

#[test]
fn market_account_has_expected_size_and_header() {
    let w = world();
    let acct = w.svm.get_account(&w.market).unwrap();
    assert_eq!(acct.data.len(), MARKET_SPACE);
    assert_eq!(acct.owner, PHOENIX);
    let d = &acct.data;
    let u64_at = |o: usize| u64::from_le_bytes(d[o..o + 8].try_into().unwrap());
    assert_eq!(u64_at(0), phoenix_cpi::MARKET_DISCRIMINANT);
    assert_eq!(u64_at(8), 1, "status Active");
    assert_eq!((u64_at(16), u64_at(24), u64_at(32)), (512, 512, 128));
    assert_eq!(&d[48..80], w.base_mint.as_ref());
    assert_eq!(&d[128..160], w.quote_mint.as_ref());
    assert_eq!(u64_at(112), 10_000, "base lot size in atoms");
    assert_eq!(u64_at(192), 1, "quote lot size in atoms");
    assert_eq!(u64_at(200), 10_000, "tick in quote atoms per base unit");
    assert_eq!(&d[208..240], w.admin.pubkey().as_ref(), "authority");
    println!("market rent lamports = {}", acct.lamports);
}

#[test]
fn pda_buys_then_sells_through_phoenix_cpi() {
    let mut w = world();
    // BUY 4 Long (400 lots) limit $4.65 -> crosses the $4.60 ask.
    let ix = cpi_swap(&w, 0, 400, 465);
    let meta = send(&mut w.svm, &[ix], &[&w.admin]).expect("cpi buy");
    let (base, quote) = ret_pair(&meta);
    assert_eq!(base, 4 * U);
    assert_eq!(quote, 18_400_000);
    assert_eq!(balance(&w.svm, &w.exec_tok), 4 * U);
    assert_eq!(balance(&w.svm, &w.exec_usd), 100 * U - 18_400_000);
    println!("CPI BUY  CU = {}", meta.compute_units_consumed);
    for l in meta.logs.iter().filter(|l| l.contains("consumed") || l.contains("phoenix-cpi")) {
        println!("  {l}");
    }

    // BUY 7 Long (700 lots) limit $4.70: walks two levels (6 left @4.60, 1 @4.70).
    let ix = cpi_swap(&w, 0, 700, 470);
    let meta = send(&mut w.svm, &[ix], &[&w.admin]).expect("cpi buy 2 levels");
    let (base, quote) = ret_pair(&meta);
    assert_eq!(base, 7 * U);
    assert_eq!(quote, 6 * 4_600_000 + 4_700_000);
    println!("CPI BUY 2 levels CU = {}", meta.compute_units_consumed);

    // SELL 2 Long (200 lots) limit $4.40 -> hits the $4.50 bid.
    let ix = cpi_swap(&w, 1, 200, 440);
    let meta = send(&mut w.svm, &[ix], &[&w.admin]).expect("cpi sell");
    let (base, quote) = ret_pair(&meta);
    assert_eq!(base, 2 * U);
    assert_eq!(quote, 9_000_000);
    assert_eq!(balance(&w.svm, &w.exec_tok), 9 * U);
    println!("CPI SELL CU = {}", meta.compute_units_consumed);
    for l in meta.logs.iter().filter(|l| l.contains("consumed") || l.contains("phoenix-cpi")) {
        println!("  {l}");
    }
}

#[test]
fn partial_fill_and_bad_limit_revert() {
    let mut w = world();
    let usd0 = balance(&w.svm, &w.exec_usd);
    // Only 15 Long rest on the ask side: a 16 Long full-fill IOC must fail.
    let err = { let ix = cpi_swap(&w, 0, 1_600, 1_000); send(&mut w.svm, &[ix], &[&w.admin]) }.unwrap_err();
    assert!(err.contains("minimum fill"), "{err}");
    // Limit below the best ask: nothing can fill.
    let err = { let ix = cpi_swap(&w, 0, 100, 459); send(&mut w.svm, &[ix], &[&w.admin]) }.unwrap_err();
    assert!(err.contains("minimum fill"), "{err}");
    // Sell more than the PDA holds (0 base): fails inside the token transfer.
    let err = { let ix = cpi_swap(&w, 1, 100, 400); send(&mut w.svm, &[ix], &[&w.admin]) }.unwrap_err();
    println!("sell without base -> {}", err.lines().next().unwrap_or(""));
    assert_eq!(balance(&w.svm, &w.exec_usd), usd0, "no funds moved on failure");
}

#[test]
fn user_signed_swap_for_comparison() {
    let mut w = world();
    let user = Keypair::new();
    w.svm.airdrop(&user.pubkey(), 1_000_000_000).unwrap();
    let ub = new_token_account(&mut w.svm, &w.admin, &w.base_mint, &user.pubkey());
    let uq = new_token_account(&mut w.svm, &w.admin, &w.quote_mint, &user.pubkey());
    mint_to(&mut w.svm, &w.admin, &w.quote_mint, &uq, 50 * U);
    let ix = swap_ioc(&w.market, &user.pubkey(), &ub, &uq, &w.base_mint, &w.quote_mint, 0, 465, 400);
    let meta = send(&mut w.svm, &[ix], &[&user]).expect("user swap");
    assert_eq!(balance(&w.svm, &ub), 4 * U);
    assert_eq!(balance(&w.svm, &uq), 50 * U - 18_400_000);
    println!("USER BUY CU = {}", meta.compute_units_consumed);
}

#[test]
fn tombstone_recovers_market_rent() {
    let mut w = world();
    let market_lamports = w.svm.get_account(&w.market).unwrap().lamports;
    // A taker trade first so the maker has free funds to withdraw.
    { let ix = cpi_swap(&w, 0, 100, 460); send(&mut w.svm, &[ix], &[&w.admin]) }.unwrap();
    let (m, mk, a) = (w.market, w.maker.pubkey(), w.admin.pubkey());
    // 1. maker cancels all orders and withdraws everything
    send(
        &mut w.svm,
        &[
            cancel_all_orders(&m, &mk, &w.maker_base, &w.maker_quote, &w.base_mint, &w.quote_mint),
            withdraw_all(&m, &mk, &w.maker_base, &w.maker_quote, &w.base_mint, &w.quote_mint),
        ],
        &[&w.maker],
    )
    .unwrap();
    // 2. authority retires and evicts the seat (removes the trader from the market)
    send(
        &mut w.svm,
        &[
            change_seat_status(&a, &m, &mk, 2),
            evict_seat(&a, &m, &mk, &w.maker_base, &w.maker_quote, &w.base_mint, &w.quote_mint),
        ],
        &[&w.admin],
    )
    .unwrap();
    // 3. Active -> Paused -> Closed -> Tombstoned (Active -> Closed is not a valid transition)
    let before = w.svm.get_account(&a).unwrap().lamports;
    let meta = send(
        &mut w.svm,
        &[change_market_status(&a, &m, 3, None), change_market_status(&a, &m, 4, None), change_market_status(&a, &m, 5, None)],
        &[&w.admin],
    )
    .unwrap();
    let after = w.svm.get_account(&a).unwrap().lamports;
    let gone = w.svm.get_account(&m).map(|x| x.lamports).unwrap_or(0);
    assert_eq!(gone, 0, "market account emptied");
    assert_eq!(after + 5_000, before + market_lamports, "authority got the market rent back (minus fee)");
    println!("tombstone: recovered {} lamports; logs:", market_lamports);
    for l in meta.logs.iter().filter(|l| l.contains("Market")) {
        println!("  {l}");
    }
    assert_eq!(balance(&w.svm, &w.maker_base), 100 * U - U, "maker got its base back, minus the 1 sold");
    assert_eq!(balance(&w.svm, &w.maker_quote), 1_000 * U + 4_600_000, "maker got quote back plus proceeds");
}
