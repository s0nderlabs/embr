//! Trading through Phoenix, end to end in LiteSVM with the REAL Phoenix Legacy binary
//! (tests/fixtures/phoenix.so, fetched by tests/fixtures/fetch-phoenix.sh): execute_intent,
//! agent_trade and approve_trade, each a Phoenix Swap CPI with the Exec PDA as trader.
//!
//! World (tests/common/world.rs): tUSD, initialize, a demo-clock H100 index, the Dec 2026
//! series, both Phoenix markets for it (embr convention, set with set_markets), a maker with an
//! approved seat resting
//!   Long:  bid 10 @ $4.50, asks 10 @ $4.60 and 5 @ $4.70
//!   Short: asks 10 @ $4.50 and 5 @ $4.65
//! Month-end refusals (MonthFinal on every trade path) live in tests/test_failures.rs.
//! Run with `anchor build && cargo test -p embr --test test_trading -- --nocapture`.
mod common;

use {
    anchor_lang::{
        solana_program::{instruction::Instruction, pubkey::Pubkey, system_instruction},
        InstructionData, Space, ToAccountMetas,
    },
    common::{phoenix::*, world::*, *},
    embr::{constants::*, error::EmbrError, events::*, state::*},
    solana_keypair::Keypair,
    solana_signer::Signer,
};

fn cu_line(label: &str, cu: u64) {
    println!("CU {label:<44} {cu:>7}");
}

/// The transaction failed inside Phoenix because the full-fill IOC could not fill
/// (`Custom(15)` = NewOrderError, "IOC order failed to meet minimum fill requirements").
fn assert_phoenix_no_fill<T>(r: Result<T, String>) {
    let e = r.err().expect("expected the Phoenix full-fill IOC to fail");
    assert!(e.contains("Custom(15)") && e.contains("minimum fill"), "expected Phoenix min-fill failure, got {e}");
}

// ---------------------------------------------------------------------------------------------
// Intents
// ---------------------------------------------------------------------------------------------

/// ABOVE fires only on a fix posted after the intent (even when the known fix already meets
/// the trigger), and only once the condition holds; token delivery, exact spend and refund.
#[test]
fn intent_above_fires_on_a_later_fix_and_delivers_tokens() {
    let mut w = World::new();
    let u = w.user(100 * U);
    let expiry = T0 + 1_000 * DAY;
    // newest fix = $4.59 (day d0), trigger ABOVE $4.50 already met, but that fix is old news.
    let intent = w.create_intent(&u, 1, SIDE_LONG, 4 * U, TRIGGER_ABOVE, 4_500_000, 4_650_000, false, expiry);
    let i: Intent = w.env.account(&intent);
    assert_eq!((i.escrow, i.created_day), (18_600_000, d0() + 1));
    assert_eq!(w.env.balance(&w.env.exec_usd), 18_600_000);
    assert_code(w.execute(&u, &intent), EmbrError::FixTooOld);

    // day d0 + 1 = $4.40: a later fix, but below the trigger.
    w.post_until(d0() + 2, 4_400_000);
    assert_code(w.execute(&u, &intent), EmbrError::IntentNotTriggered);

    // day d0 + 2 = $4.60: fires. 4 Long fill at the $4.60 ask = 18.40 tUSD, 0.20 refunded.
    w.post_until(d0() + 3, 4_600_000);
    let usd_before = w.env.balance(&u.usd);
    let cranker_before = w.env.svm.get_account(&w.cranker.pubkey()).unwrap().lamports;
    let replay = w.exec_intent_ix(&u, &intent, w.long_mkt);
    let (logs, cu) = w.execute_cu(&u, &intent).expect("execute_intent");
    cu_line("execute_intent (token delivery, 1 level)", cu);
    assert_eq!(w.env.balance(&u.long), 4 * U, "tokens delivered to the owner");
    assert_eq!(w.env.balance(&u.usd), usd_before + 200_000, "escrow - spent refunded");
    assert_eq!(w.env.balance(&w.env.exec_usd), 0, "nothing left behind in exec_usd");
    assert_eq!(w.env.balance(&pda(&[EXEC_TOK_SEED, w.long_mint.as_ref()])), 0);
    assert!(!w.env.exists(&intent), "intent closed");
    let ev = events::<IntentExecuted>(&logs);
    assert_eq!(ev.len(), 1);
    let e = &ev[0];
    assert_eq!((e.fix_day, e.fix_value, e.spent, e.q, e.refund), (d0() + 2, 4_600_000, 18_400_000, 4 * U, 200_000));
    assert_eq!((e.daily, e.position, e.executor), (false, Pubkey::default(), w.cranker.pubkey()));
    // The cranker paid only the fee (no Position rent on a token delivery).
    assert_eq!(w.env.svm.get_account(&w.cranker.pubkey()).unwrap().lamports, cranker_before - 5_000);
    // Replay is impossible: the intent is gone.
    let cranker = w.cranker.insecure_clone();
    assert!(w.env.send(&[replay], &[&cranker]).is_err());
    assert_eq!(w.env.balance(&u.long), 4 * U);
}

/// A carried day repeats last_value, a price already known at placement: it never fires an
/// intent, even when that value meets the trigger. The next real post does.
#[test]
fn intent_never_fires_on_a_carried_day() {
    let mut w = World::new();
    let u = w.user(100 * U);
    // newest fix = $4.59 (day d0); ABOVE $4.50 would be met by it.
    let intent = w.create_intent(&u, 1, SIDE_LONG, 4 * U, TRIGGER_ABOVE, 4_500_000, 4_650_000, false, T0 + 1_000 * DAY);
    assert_eq!(w.env.account::<Intent>(&intent).created_day, d0() + 1);

    // Day d0 + 1 is not posted; after grace anyone carries $4.59 into it.
    let day = d0() + 1;
    w.env.set_time(demo_clock().day_start(day + 1) + 120);
    let cranker = w.cranker.insecure_clone();
    w.env.ok(&[carry_ix(&w.gpu, &cranker.pubkey(), day)], &[&cranker]);
    let g = w.env.gpu_index(&w.gpu);
    let newest = *g.newest().unwrap();
    assert_eq!((newest.day, newest.value, newest.status), (day, 4_590_000, FIX_CARRIED));
    assert_code(w.execute(&u, &intent), EmbrError::FixTooOld);
    assert!(w.env.exists(&intent), "escrow still held");

    // Day d0 + 2 = $4.60, a real post: fires.
    w.post_until(d0() + 3, 4_600_000);
    let logs = w.execute(&u, &intent).expect("execute_intent after a real post");
    let e = &events::<IntentExecuted>(&logs)[0];
    assert_eq!((e.fix_day, e.fix_value), (d0() + 2, 4_600_000));
    assert_eq!(w.env.balance(&u.long), 4 * U);
}

/// BELOW with daily delivery: the bought Short is burned into a Position for the owner, the
/// executor pays its rent, paid_now matches the series math after sync.
#[test]
fn intent_below_daily_opens_a_position() {
    let mut w = World::new();
    let u = w.user(100 * U);
    let intent = w.create_intent(&u, 2, SIDE_SHORT, 2 * U, TRIGGER_BELOW, 4_400_000, 4_550_000, true, T0 + 1_000 * DAY);
    let i: Intent = w.env.account(&intent);
    assert_eq!(i.escrow, 9_100_000);
    // A later fix above the trigger does not fire it.
    w.post_until(d0() + 2, 4_590_000);
    assert_code(w.execute(&u, &intent), EmbrError::IntentNotTriggered);
    // Post $4.30 through Dec 1 (series day 1), so the series has one day to apply.
    let dec1 = embr_math::days_from_civil(2026, 12, 1).unwrap() as u32;
    w.post_until(dec1 + 1, 4_300_000);
    let cranker_before = w.env.svm.get_account(&w.cranker.pubkey()).unwrap().lamports;
    let short_supply_before = {
        let s: Series = w.env.account(&w.series);
        s.short_in_positions
    };
    let (logs, cu) = w.execute_cu(&u, &intent).expect("execute_intent daily");
    cu_line("execute_intent (daily Position, sync 1 day)", cu);

    let position = w.position(&u.key(), 1_002);
    let p: Position = w.env.account(&position);
    let s: Series = w.env.account(&w.series);
    assert_eq!(s.k, 1, "series synced before opening");
    assert_eq!((p.owner, p.payee, p.rent_payer, p.side, p.q, p.daily, p.closed), (u.key(), u.key(), w.cranker.pubkey(), SIDE_SHORT, 2 * U, true, false));
    assert_eq!((p.nonce, p.opened_k), (1_002, 1));
    let owed = s.owed(SIDE_SHORT, 2 * U).unwrap();
    assert_eq!(owed, 316_129, "2 Short after one $4.30 day: floor(2 * (9.20 - 4.30) / 31)");
    assert_eq!(p.paid, owed);
    assert_eq!(s.short_in_positions, short_supply_before + 2 * U);
    assert_eq!(w.env.balance(&u.short), 0, "tokens went into the Position, not the wallet");
    assert_eq!(w.env.balance(&pda(&[EXEC_TOK_SEED, w.short_mint.as_ref()])), 0, "bought tokens burned");
    // 2 Short at $4.50 = 9.00; refund 0.10; paid_now on top.
    assert_eq!(w.env.balance(&u.usd), 100 * U - 9_100_000 + 100_000 + owed);
    assert_eq!(w.env.balance(&w.env.exec_usd), 0);
    let rent = w.env.svm.minimum_balance_for_rent_exemption(8 + Position::INIT_SPACE);
    assert_eq!(w.env.svm.get_account(&w.cranker.pubkey()).unwrap().lamports, cranker_before - 5_000 - rent);
    let ev = events::<IntentExecuted>(&logs);
    assert_eq!((ev[0].position, ev[0].spent, ev[0].refund, ev[0].fix_value), (position, 9_000_000, 100_000, 4_300_000));
    assert_eq!(events::<PositionOpened>(&logs)[0].paid_now, owed);
}

/// Max price respected (book above it), a partial book fails as a whole, the escrow stays
/// intact; a 2-level fill spends the exact sum and refunds the rest. Other intents' escrow in
/// the shared exec_usd is never touched.
#[test]
fn intent_max_price_partial_book_and_two_levels() {
    let mut w = World::new();
    let u = w.user(200 * U);
    let expiry = T0 + 1_000 * DAY;
    let cheap = w.create_intent(&u, 1, SIDE_LONG, U, TRIGGER_ABOVE, 100_000, 4_550_000, false, expiry);
    let big = w.create_intent(&u, 2, SIDE_LONG, 16 * U, TRIGGER_ABOVE, 100_000, 4_700_000, false, expiry);
    let two = w.create_intent(&u, 3, SIDE_LONG, 12 * U, TRIGGER_ABOVE, 100_000, 4_700_000, false, expiry);
    let escrow_total = 4_550_000 + 75_200_000 + 56_400_000;
    assert_eq!(w.env.balance(&w.env.exec_usd), escrow_total);
    w.post_until(d0() + 2, 4_590_000);

    // Best ask $4.60 > max $4.55: nothing fills, tx fails, escrow untouched.
    assert_phoenix_no_fill(w.execute(&u, &cheap));
    // 16 Long wanted, only 15 resting: full fill impossible, whole tx reverts.
    assert_phoenix_no_fill(w.execute(&u, &big));
    assert_eq!(w.env.balance(&w.env.exec_usd), escrow_total);
    assert!(w.env.exists(&cheap) && w.env.exists(&big));
    assert_eq!(w.env.account::<Intent>(&big).escrow, 75_200_000);

    // 12 Long: 10 @ $4.60 + 2 @ $4.70 = 55.40, escrow 56.40, refund 1.00.
    let usd_before = w.env.balance(&u.usd);
    let (logs, cu) = w.execute_cu(&u, &two).expect("two-level fill");
    cu_line("execute_intent (token delivery, 2 levels)", cu);
    assert_eq!(events::<IntentExecuted>(&logs)[0].spent, 55_400_000);
    assert_eq!(w.env.balance(&u.long), 12 * U);
    assert_eq!(w.env.balance(&u.usd), usd_before + 1_000_000);
    assert_eq!(w.env.balance(&w.env.exec_usd), 4_550_000 + 75_200_000, "only that intent's escrow moved");
}

/// expire_intent (anyone, after expiry) and cancel_intent (owner) refund in full; an expired
/// intent cannot execute.
#[test]
fn intent_expiry_and_cancel_refund() {
    let mut w = World::new();
    let u = w.user(100 * U);
    let stranger = Keypair::new();
    w.env.svm.airdrop(&stranger.pubkey(), SOL).unwrap();
    let now = w.env.now();
    let a = w.create_intent(&u, 1, SIDE_LONG, 4 * U, TRIGGER_ABOVE, 100_000, 4_650_000, false, now + 3 * DAY);
    let b = w.create_intent(&u, 2, SIDE_LONG, 2 * U, TRIGGER_ABOVE, 100_000, 4_650_000, false, now + 100 * DAY);
    assert_eq!(w.env.balance(&u.usd), 100 * U - 18_600_000 - 9_300_000);

    let ix = w.expire_intent_ix(&u, &a);
    w.env.fails(&[ix], &[&stranger], code(EmbrError::IntentNotExpired));

    // Fixes keep coming, but the intent ran out of time.
    let nd = w.next_day();
    w.post_until(nd + 4, 4_590_000);
    assert!(w.env.now() >= now + 3 * DAY);
    assert_code(w.execute(&u, &a), EmbrError::IntentExpired);
    let ix = w.expire_intent_ix(&u, &a);
    w.env.ok(&[ix], &[&stranger]);
    assert!(!w.env.exists(&a));
    assert_eq!(w.env.balance(&u.usd), 100 * U - 9_300_000);

    let ix = w.cancel_intent_ix(&u.key(), &u.usd, &b, &u.key());
    w.env.ok(&[ix], &[&u.kp]);
    assert_eq!(w.env.balance(&u.usd), 100 * U);
    assert_eq!(w.env.balance(&w.env.exec_usd), 0);
}

/// A look-alike market (same mints, real Phoenix, attacker's resting ask) is refused on every
/// path, as is the other side's market and a real market passed with foreign vaults.
#[test]
fn look_alike_and_wrong_markets_are_rejected() {
    let mut w = World::new();
    let u = w.user(200 * U);
    // Attacker: own Long/tUSD market with an ask at the victim's max price.
    let attacker = w.user(100 * U);
    let fake = create_market(&mut w.env, &attacker.kp, &w.long_mint);
    let mk = w.maker.key();
    approve_seat(&mut w.env, &attacker.kp, &fake, &mk);
    let (m_long, m_usd, long_mint, usd) = (w.maker.long, w.maker.usd, w.long_mint, w.env.usd_mint);
    let maker = w.maker.kp.insecure_clone();
    w.env.ok(&[place_multiple_post_only(&fake.market, &mk, &m_long, &m_usd, &long_mint, &usd, &[], &[(465, 500)])], &[&maker]);
    let header = w.env.data(&fake.market);
    assert_eq!(&header[48..80], w.long_mint.as_ref(), "same base mint");
    assert_eq!(&header[128..160], w.env.usd_mint.as_ref(), "same quote mint");

    let intent = w.create_intent(&u, 1, SIDE_LONG, 4 * U, TRIGGER_ABOVE, 100_000, 4_650_000, false, T0 + 1_000 * DAY);
    w.post_until(d0() + 2, 4_590_000);
    let cranker = w.cranker.insecure_clone();
    let mixed = Mkt { market: w.long_mkt.market, base_vault: fake.base_vault, quote_vault: fake.quote_vault };
    for (label, m) in [("look-alike", fake), ("other side", w.short_mkt), ("foreign vaults", mixed)] {
        let ix = w.exec_intent_ix(&u, &intent, m);
        let r = w.env.send_cu(&[ix], &[&cranker]);
        assert!(r.as_ref().is_err(), "{label} accepted");
        assert_code(r, EmbrError::BadMarket);
    }

    // Agent and approval paths refuse it too.
    let agent = Keypair::new();
    w.env.svm.airdrop(&agent.pubkey(), SOL).unwrap();
    let now = w.env.now();
    w.create_allowance(&u, &agent.pubkey(), 50 * U, 5 * U, 5, now + 10 * UTC_DAY);
    let ix = w.agent_trade_ix(&agent.pubkey(), &u, SIDE_LONG, U, 4_650_000, false, 9, fake);
    assert_code(w.env.send_cu(&[ix], &[&agent]), EmbrError::BadMarket);
    let approval = w.request_approval(&agent, &u, 1, SIDE_LONG, 4 * U, 4_650_000, false, now + 1_000);
    let ix = w.approve_ix_on(&u.key(), &u, &agent.pubkey(), &approval, fake);
    assert_code(w.env.send_cu(&[ix], &[&u.kp]), EmbrError::BadMarket);

    // Everything still in escrow; the real market works.
    assert_eq!(w.env.balance(&w.env.exec_usd), 18_600_000 + 50 * U);
    w.execute(&u, &intent).expect("real market");
    assert_eq!(w.env.balance(&u.long), 4 * U);
    assert_eq!(w.env.balance(&w.env.exec_usd), 50 * U);
}

// ---------------------------------------------------------------------------------------------
// Agents and approvals
// ---------------------------------------------------------------------------------------------

/// Per-trade cap, trades per UTC day with rollover, delivery to the OWNER (tokens and daily
/// Position), the end time, and revoke refunding what is left.
#[test]
fn agent_caps_day_rollover_end_and_revoke() {
    let mut w = World::new();
    let owner = w.user(200 * U);
    let agent = Keypair::new();
    w.env.svm.airdrop(&agent.pubkey(), SOL).unwrap();
    let now = w.env.now();
    let end_ts = now + 3 * UTC_DAY;
    let allowance = w.create_allowance(&owner, &agent.pubkey(), 100 * U, 20 * U, 2, end_ts);
    assert_eq!(w.env.balance(&owner.usd), 100 * U);

    // 1. 4 Long @ <= $4.65 (cost bound 18.60 <= cap 20): fills at $4.60 = 18.40.
    let (logs, cu) = w.agent_trade_cu(&agent, &owner, SIDE_LONG, 4 * U, 4_650_000, false, 1).expect("agent trade 1");
    cu_line("agent_trade (token delivery)", cu);
    assert_eq!(w.env.balance(&owner.long), 4 * U, "tokens go to the owner, not the agent");
    let al: AgentAllowance = w.env.account(&allowance);
    assert_eq!((al.spent, al.escrow, al.trades_today), (18_400_000, 81_600_000, 1));
    let ev = &events::<AgentTrade>(&logs)[0];
    assert_eq!((ev.owner, ev.agent, ev.spent, ev.q), (owner.key(), agent.pubkey(), 18_400_000, 4 * U));

    // 2. 5 Long @ <= $4.65 = 23.25 > cap 20.
    assert_code(w.agent_trade(&agent, &owner, SIDE_LONG, 5 * U, 4_650_000, false, 2), EmbrError::CapExceeded);

    // 3. Daily: 2 Short @ <= $4.55 (9.10) -> Position for the owner, rent paid by the agent
    //    (a daily agent_trade nonce lives in the agent-trade space).
    let n3 = AGENT_TRADE_NONCES | 3;
    let (logs, cu) = w.agent_trade_cu(&agent, &owner, SIDE_SHORT, 2 * U, 4_550_000, true, n3).expect("agent trade daily");
    cu_line("agent_trade (daily Position)", cu);
    let position = w.position(&owner.key(), n3);
    let p: Position = w.env.account(&position);
    assert_eq!((p.owner, p.payee, p.rent_payer, p.q, p.side), (owner.key(), owner.key(), agent.pubkey(), 2 * U, SIDE_SHORT));
    assert_eq!(events::<AgentTrade>(&logs)[0].position, position);
    let al: AgentAllowance = w.env.account(&allowance);
    assert_eq!((al.spent, al.escrow, al.trades_today), (27_400_000, 72_600_000, 2));

    // 4. Third trade the same UTC day.
    assert_code(w.agent_trade(&agent, &owner, SIDE_LONG, U, 4_650_000, false, 4), EmbrError::TradesPerDayExceeded);

    // 5. Next UTC day: the counter rolls over.
    let day_start = al.day_start_ts;
    w.env.set_time(day_start + UTC_DAY + 5);
    w.agent_trade(&agent, &owner, SIDE_LONG, U, 4_600_000, false, 5).expect("trade after rollover");
    let al: AgentAllowance = w.env.account(&allowance);
    assert_eq!((al.trades_today, al.day_start_ts), (1, day_start + UTC_DAY));
    assert_eq!((al.spent, al.escrow), (32_000_000, 68_000_000));
    assert_eq!(w.env.balance(&owner.long), 5 * U);

    // 6. Someone else cannot use the allowance (it is keyed by the agent signer), and tokens
    //    cannot be routed to an account the owner does not own.
    let thief = Keypair::new();
    w.env.svm.airdrop(&thief.pubkey(), SOL).unwrap();
    let mut ix = w.agent_trade_ix(&thief.pubkey(), &owner, SIDE_LONG, U, 4_650_000, false, 6, w.long_mkt);
    ix.accounts[2].pubkey = allowance; // the owner's real allowance, signed by the thief
    assert!(w.env.send(&[ix], &[&thief]).is_err());
    let thief_long = w.env.put_token_account(w.long_mint, thief.pubkey());
    let mut ix = w.agent_trade_ix(&agent.pubkey(), &owner, SIDE_LONG, U, 4_650_000, false, 6, w.long_mkt);
    ix.accounts[8].pubkey = thief_long; // owner_tok
    assert!(w.env.send(&[ix], &[&agent]).is_err());
    assert_eq!(w.env.balance(&thief_long), 0);

    // 7. After end_ts nothing trades.
    w.env.set_time(end_ts);
    assert_code(w.agent_trade(&agent, &owner, SIDE_LONG, U, 4_650_000, false, 7), EmbrError::AllowanceExpired);

    // 8. Revoke refunds the unspent escrow and closes the allowance.
    let usd_before = w.env.balance(&owner.usd);
    w.revoke(&owner, &agent.pubkey());
    assert_eq!(w.env.balance(&owner.usd), usd_before + 68_000_000);
    assert_eq!(w.env.balance(&w.env.exec_usd), 0);
    assert!(!w.env.exists(&allowance));
    assert!(w.agent_trade(&agent, &owner, SIDE_LONG, U, 4_650_000, false, 8).is_err());
}

/// The budget (escrow) bounds the agent even inside its cap.
#[test]
fn agent_budget_runs_out() {
    let mut w = World::new();
    let owner = w.user(100 * U);
    let agent = Keypair::new();
    w.env.svm.airdrop(&agent.pubkey(), SOL).unwrap();
    let now = w.env.now();
    let allowance = w.create_allowance(&owner, &agent.pubkey(), 25 * U, 20 * U, 10, now + UTC_DAY);
    w.agent_trade(&agent, &owner, SIDE_LONG, 4 * U, 4_650_000, false, 1).expect("first trade");
    assert_eq!(w.env.account::<AgentAllowance>(&allowance).escrow, 6_600_000);
    // 2 Long @ <= $4.65 = 9.30 > 6.60 left.
    assert_code(w.agent_trade(&agent, &owner, SIDE_LONG, 2 * U, 4_650_000, false, 2), EmbrError::EscrowShort);
    w.agent_trade(&agent, &owner, SIDE_LONG, U, 4_650_000, false, 3).expect("1 Long fits");
    assert_eq!(w.env.account::<AgentAllowance>(&allowance).escrow, 2_000_000);
    w.revoke(&owner, &agent.pubkey());
    assert_eq!(w.env.balance(&owner.usd), 100 * U - 18_400_000 - 4_600_000);
    assert_eq!(w.env.balance(&w.env.exec_usd), 0);
}

/// A trade above the agent's cap goes through request_approval and is executed by the owner
/// (outside the cap and the daily count, within the escrow); approvals cannot be replayed,
/// expire, and cannot be approved by the agent.
#[test]
fn approval_above_cap_executed_by_owner() {
    let mut w = World::new();
    let owner = w.user(200 * U);
    let agent = Keypair::new();
    w.env.svm.airdrop(&agent.pubkey(), SOL).unwrap();
    let now = w.env.now();
    let allowance = w.create_allowance(&owner, &agent.pubkey(), 100 * U, 5 * U, 1, now + 10 * UTC_DAY);
    assert_code(w.agent_trade(&agent, &owner, SIDE_LONG, 4 * U, 4_650_000, false, 1), EmbrError::CapExceeded);

    let approval = w.request_approval(&agent, &owner, 1, SIDE_LONG, 4 * U, 4_650_000, false, now + 1_000);
    // The agent cannot approve its own request.
    let ix = w.approve_ix(&agent.pubkey(), &owner, &agent.pubkey(), &approval);
    assert!(w.env.send(&[ix], &[&agent]).is_err());

    let agent_before = w.env.svm.get_account(&agent.pubkey()).unwrap().lamports;
    let ix = w.approve_ix(&owner.key(), &owner, &agent.pubkey(), &approval);
    let (logs, cu) = w.env.send_cu(&[ix], &[&owner.kp]).expect("approve_trade");
    cu_line("approve_trade (token delivery)", cu);
    assert_eq!(w.env.balance(&owner.long), 4 * U);
    let al: AgentAllowance = w.env.account(&allowance);
    assert_eq!((al.spent, al.escrow, al.trades_today), (18_400_000, 81_600_000, 0));
    assert!(!w.env.exists(&approval), "approval closed on execution");
    let rent = w.env.svm.minimum_balance_for_rent_exemption(8 + Approval::INIT_SPACE);
    assert_eq!(w.env.svm.get_account(&agent.pubkey()).unwrap().lamports, agent_before + rent, "approval rent back to the agent");
    let ev = &events::<ApprovalExecuted>(&logs)[0];
    assert_eq!((ev.approval, ev.spent, ev.q, ev.owner), (approval, 18_400_000, 4 * U, owner.key()));
    // No replay.
    w.request_approval(&agent, &owner, 9, SIDE_LONG, U, 4_650_000, false, now + 1_000);
    let ix = {
        let mut ix = w.approve_ix(&owner.key(), &owner, &agent.pubkey(), &pda(&[APPROVAL_SEED, allowance.as_ref(), &9u64.to_le_bytes()]));
        ix.accounts[3].pubkey = approval; // the executed (closed) approval
        ix
    };
    assert!(w.env.send(&[ix], &[&owner.kp]).is_err());

    // Daily approval: 2 Short -> Position (approval-space nonce) for the owner, rent from the
    // owner's payer.
    let n3 = APPROVAL_NONCES | 3;
    let a3 = w.request_approval(&agent, &owner, n3, SIDE_SHORT, 2 * U, 4_550_000, true, now + 1_000);
    let ix = w.approve_ix(&owner.key(), &owner, &agent.pubkey(), &a3);
    let (logs, cu) = w.env.send_cu(&[ix], &[&owner.kp]).expect("approve daily");
    cu_line("approve_trade (daily Position)", cu);
    let p: Position = w.env.account(&w.position(&owner.key(), n3));
    assert_eq!((p.owner, p.rent_payer, p.q, p.side), (owner.key(), owner.key(), 2 * U, SIDE_SHORT));
    assert_eq!(events::<ApprovalExecuted>(&logs)[0].position, w.position(&owner.key(), n3));

    // Expired approval: refused, then closable by anyone.
    let a4 = w.request_approval(&agent, &owner, 4, SIDE_LONG, U, 4_650_000, false, now + 1_000);
    w.env.set_time(now + 1_000);
    let ix = w.approve_ix(&owner.key(), &owner, &agent.pubkey(), &a4);
    assert_code(w.env.send_cu(&[ix], &[&owner.kp]), EmbrError::ApprovalExpired);
    let ix = Instruction::new_with_bytes(
        embr::id(),
        &embr::instruction::CloseApproval {}.data(),
        embr::accounts::CloseApproval { approval: a4, rent_payer: agent.pubkey() }.to_account_metas(None),
    );
    let cranker = w.cranker.insecure_clone();
    w.env.ok(&[ix], &[&cranker]);
    assert!(!w.env.exists(&a4));
}

/// A pre-funded Position address (griefing by sending it lamports) does not block delivery.
#[test]
fn prefunded_position_address_still_opens() {
    let mut w = World::new();
    let owner = w.user(100 * U);
    let agent = Keypair::new();
    w.env.svm.airdrop(&agent.pubkey(), SOL).unwrap();
    let now = w.env.now();
    w.create_allowance(&owner, &agent.pubkey(), 50 * U, 20 * U, 5, now + UTC_DAY);
    let nonce = AGENT_TRADE_NONCES | 77;
    let position = w.position(&owner.key(), nonce);
    let griefer = Keypair::new();
    w.env.svm.airdrop(&griefer.pubkey(), SOL).unwrap();
    let dust = w.env.svm.minimum_balance_for_rent_exemption(0);
    w.env.ok(&[system_instruction::transfer(&griefer.pubkey(), &position, dust)], &[&griefer]);
    w.agent_trade(&agent, &owner, SIDE_LONG, U, 4_650_000, true, nonce).expect("opens despite prefund");
    let p: Position = w.env.account(&position);
    assert_eq!((p.q, p.owner), (U, owner.key()));
    let rent = w.env.svm.minimum_balance_for_rent_exemption(8 + Position::INIT_SPACE);
    assert_eq!(w.env.svm.get_account(&position).unwrap().lamports, rent);
}

// ---------------------------------------------------------------------------------------------
// Nonce spaces
// ---------------------------------------------------------------------------------------------

/// Daily Position nonces are split by who picks them, so an agent can never create the
/// Position an owner's intent will need: an intent's position_nonce has the top bit clear,
/// agent_trade uses the `10` space and daily approvals the `11` space. Non-daily trades are
/// not constrained (they open no Position).
#[test]
fn agent_nonces_cannot_take_an_owner_position() {
    let mut w = World::new();
    let owner = w.user(200 * U);
    let agent = Keypair::new();
    w.env.svm.airdrop(&agent.pubkey(), SOL).unwrap();
    let now = w.env.now();
    let far = now + 10 * UTC_DAY;
    w.create_allowance(&owner, &agent.pubkey(), 100 * U, 20 * U, 10, far);

    // The owner's daily intent; the helper sets position_nonce = 1_000 + nonce.
    let intent = w.create_intent(&owner, 2, SIDE_SHORT, 2 * U, TRIGGER_BELOW, 4_400_000, 4_550_000, true, far);
    let target = w.env.account::<Intent>(&intent).position_nonce;
    assert_eq!(target, 1_002);

    // The agent cannot open (or reserve through an approval) a daily Position at that nonce,
    // nor use the other agent space.
    assert_code(w.agent_trade(&agent, &owner, SIDE_SHORT, U, 4_550_000, true, target), EmbrError::BadParams);
    assert_code(
        w.agent_trade(&agent, &owner, SIDE_SHORT, U, 4_550_000, true, APPROVAL_NONCES | target),
        EmbrError::BadParams,
    );
    for n in [target, AGENT_TRADE_NONCES | target] {
        let ix = w.request_approval_ix(&agent, &owner, n, SIDE_SHORT, U, 4_550_000, true, far);
        assert_code(w.env.send_cu(&[ix], &[&agent]), EmbrError::BadParams);
    }
    // Inside its own spaces it trades; non-daily nonces are free.
    w.agent_trade(&agent, &owner, SIDE_SHORT, U, 4_550_000, true, AGENT_TRADE_NONCES | target).expect("agent space");
    w.agent_trade(&agent, &owner, SIDE_LONG, U, 4_650_000, false, target).expect("non-daily, any nonce");
    w.request_approval(&agent, &owner, APPROVAL_NONCES | target, SIDE_SHORT, U, 4_550_000, true, far);
    assert!(!w.env.exists(&w.position(&owner.key(), target)));

    // A daily intent cannot pick a nonce in the agent space (non-daily may).
    let ix = w.create_intent_ix(&owner, AGENT_NONCE_BIT, SIDE_SHORT, U, TRIGGER_BELOW, 4_400_000, 4_550_000, true, far);
    assert_code(w.env.send_cu(&[ix], &[&owner.kp]), EmbrError::BadParams);
    w.create_intent(&owner, AGENT_NONCE_BIT, SIDE_SHORT, U, TRIGGER_BELOW, 4_400_000, 4_550_000, false, far);

    // The owner's intent still opens its Position when it fires.
    let dec1 = embr_math::days_from_civil(2026, 12, 1).unwrap() as u32;
    w.post_until(dec1 + 1, 4_300_000);
    w.execute(&owner, &intent).expect("owner's daily intent executes");
    let p: Position = w.env.account(&w.position(&owner.key(), target));
    assert_eq!((p.owner, p.nonce, p.q), (owner.key(), target, 2 * U));
}
