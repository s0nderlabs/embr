//! Failure modes, one short story per test. Each test sets up an honest world, has someone try
//! the wrong thing, and checks the program refuses it with the named error and that no money
//! moved. Runs the built program (target/deploy/embr.so) and the real Phoenix Legacy binary
//! (tests/fixtures/phoenix.so) in LiteSVM; the three on_report stories also need Chainlink's
//! mock forwarder binary and print SKIP without it (EMBR_REQUIRE_CRE_FIXTURE=1 makes that fail).
//!
//! World (tests/common/world.rs): a demo-clock H100 index (600 s days) that posted $4.59 for
//! Nov 1 2026, the Dec 2026 series (floor $2.25, cap $9.20) with both Phoenix markets set, and
//! a maker resting Long asks 10 @ $4.60 and 5 @ $4.70, Short asks 10 @ $4.50 and 5 @ $4.65.
//!
//! Run with `anchor build && cargo test -p embr --test test_failures`.
mod common;

use {
    anchor_lang::solana_program::pubkey::Pubkey,
    common::{
        cre::{self, CreWorld},
        world::*,
        *,
    },
    embr::{constants::*, error::EmbrError as E, events::*, state::*},
    solana_keypair::Keypair,
    solana_signer::Signer,
};

// =============================================================================================
// Admin
// =============================================================================================

/// The program is deployed; a stranger races the deployer to `initialize` and make himself
/// admin. Only the program's upgrade authority may initialize, so he is refused, the real
/// deployer succeeds, and nobody can initialize a second time.
#[test]
fn initialize_by_someone_other_than_the_upgrade_authority_is_refused() {
    let mut env = Env::new(T0);
    let stranger = funded(&mut env, 1);
    let ix = env.initialize_ix(&stranger.pubkey(), 1_000 * U);
    assert_code(env.send(&[ix], &[&stranger]), E::NotUpgradeAuthority);
    assert!(!env.exists(&env.config), "no Config was created");

    env.initialize(1_000 * U);
    assert_eq!(env.account::<Config>(&env.config).admin, env.admin.pubkey());
    let admin = env.admin.insecure_clone();
    let again = env.initialize_ix(&admin.pubkey(), 1_000 * U);
    assert!(env.send(&[again], &[&admin]).is_err(), "Config already exists");
}

/// A stranger tries every admin-only instruction: set_roles, set_faucet_params, register_gpu,
/// set_posters, set_markets and mint_float. Each one is refused with NotAdmin and the config,
/// the index and the series are unchanged.
#[test]
fn admin_instructions_refuse_a_stranger() {
    let mut w = World::new();
    let stranger = funded(&mut w.env, 10);
    let s = stranger.pubkey();
    let gpu = w.gpu;
    let cfg_before = w.env.data(&w.env.config);

    let ix = w.env.set_roles_ix(&s, Pubkey::new_unique(), s, [1; 20], *b"embr-fix\0\0");
    assert_code(w.env.send(&[ix], &[&stranger]), E::NotAdmin);
    let ix = set_faucet_params_ix(&w.env, &s, u64::MAX);
    assert_code(w.env.send(&[ix], &[&stranger]), E::NotAdmin);
    let ix = register_gpu_ix(&w.env, &s, *b"FAKE\0\0\0\0", demo_clock(), d0());
    assert_code(w.env.send(&[ix], &[&stranger]), E::NotAdmin);
    let ix = set_posters_ix(&w.env, &s, &gpu, [s, Pubkey::default()]);
    assert_code(w.env.send(&[ix], &[&stranger]), E::NotAdmin);
    let ix = w.set_markets_ix(&s, w.short_mkt.market, w.long_mkt.market);
    assert_code(w.env.send(&[ix], &[&stranger]), E::NotAdmin);
    let thief_usd = w.env.put_token_account(w.env.usd_mint, s);
    let ix = mint_float_ix(&w.env, &s, &thief_usd, 1_000_000 * U);
    assert_code(w.env.send(&[ix], &[&stranger]), E::NotAdmin);

    assert_eq!(w.env.data(&w.env.config), cfg_before, "config untouched");
    assert!(!w.env.gpu_index(&gpu).posters.contains(&s));
    assert!(!w.env.exists(&pda(&[GPU_SEED, b"FAKE\0\0\0\0"])));
    assert_eq!(w.series_state().long_market, w.long_mkt.market);
    assert_eq!(w.env.balance(&thief_usd), 0);
}

// =============================================================================================
// Daily index
// =============================================================================================

/// Nov 2 ends at T0 + 1200 on the demo clock. A fix for Nov 2 one second early is refused
/// (DayNotEnded); at the boundary it is accepted.
#[test]
fn a_fix_for_a_day_that_has_not_ended_is_refused() {
    let mut w = World::new();
    let poster = w.env.poster.insecure_clone();
    let day = w.next_day();
    let end = demo_clock().day_start(day + 1);
    w.env.set_time(end - 1);
    let ix = w.env.post_fix_ix(&w.gpu, &poster.pubkey(), day, vec![4_600_000; 5], 0);
    assert_code(w.env.send(&[ix], &[&poster]), E::DayNotEnded);
    assert_eq!(w.next_day(), day);
    w.env.set_time(end);
    let ix = w.env.post_fix_ix(&w.gpu, &poster.pubkey(), day, vec![4_600_000; 5], 0);
    w.env.ok(&[ix], &[&poster]);
    assert_eq!(w.next_day(), day + 1);
}

/// Days are written strictly in order. Skipping ahead to Nov 3 while Nov 2 is missing, or
/// rewriting Nov 1 which is already posted, is refused (DayNotNext). Nov 2 itself goes in.
#[test]
fn a_fix_must_be_for_the_next_day() {
    let mut w = World::new();
    let poster = w.env.poster.insecure_clone();
    let day = w.next_day(); // Nov 2
    w.env.set_time(demo_clock().day_start(day + 3));
    for d in [day + 1, day - 1] {
        let ix = w.env.post_fix_ix(&w.gpu, &poster.pubkey(), d, vec![9_990_000; 5], 0);
        assert_code(w.env.send(&[ix], &[&poster]), E::DayNotNext);
    }
    assert_eq!(w.env.gpu_index(&w.gpu).slot(day - 1).value, 4_590_000, "Nov 1 unchanged");
    let ix = w.env.post_fix_ix(&w.gpu, &poster.pubkey(), day, vec![4_600_000; 5], 0);
    w.env.ok(&[ix], &[&poster]);
}

/// A stranger posts a price for the index. Only the index's posters may (NotPoster). Once the
/// admin adds him with set_posters he can.
#[test]
fn a_stranger_cannot_post_a_fix() {
    let mut w = World::new();
    let stranger = funded(&mut w.env, 1);
    let day = w.next_day();
    w.env.set_time(demo_clock().day_start(day + 1));
    let ix = w.env.post_fix_ix(&w.gpu, &stranger.pubkey(), day, vec![1_000_000; 5], 0);
    assert_code(w.env.send(&[ix], &[&stranger]), E::NotPoster);
    assert_eq!(w.next_day(), day);

    let admin = w.env.admin.insecure_clone();
    let posters = [w.env.poster.pubkey(), stranger.pubkey()];
    let ix = set_posters_ix(&w.env, &admin.pubkey(), &w.gpu, posters);
    w.env.ok(&[ix], &[&admin]);
    let ix = w.env.post_fix_ix(&w.gpu, &stranger.pubkey(), day, vec![4_600_000; 5], 0);
    w.env.ok(&[ix], &[&stranger]);
}

/// Nobody posted Nov 2. A carry (repeat yesterday's value) cannot happen before the day ends,
/// a stranger must wait out the 120 s grace (GraceNotOver), and after it anyone may carry. A
/// poster may carry as soon as a day ends. An index that never had a first post has no
/// yesterday to carry (DayNotNext).
#[test]
fn carry_waits_for_the_grace_period_then_anyone_may_carry() {
    let mut w = World::new();
    let stranger = funded(&mut w.env, 1);
    let poster = w.env.poster.insecure_clone();
    let day = w.next_day(); // Nov 2
    let end = demo_clock().day_start(day + 1);

    w.env.set_time(end - 1);
    assert_code(w.env.send(&[carry_ix(&w.gpu, &poster.pubkey(), day)], &[&poster]), E::DayNotEnded);
    w.env.set_time(end + 119);
    assert_code(w.env.send(&[carry_ix(&w.gpu, &stranger.pubkey(), day)], &[&stranger]), E::GraceNotOver);
    w.env.set_time(end + 120);
    let logs = w.env.ok(&[carry_ix(&w.gpu, &stranger.pubkey(), day)], &[&stranger]);
    assert_eq!(events::<FixCarried>(&logs)[0].value, 4_590_000);
    let f = *w.env.gpu_index(&w.gpu).slot(day);
    assert_eq!((f.day, f.value, f.status, f.n), (day, 4_590_000, FIX_CARRIED, 0));

    // Nov 3: the poster carries right at the end of the day, no grace needed.
    w.env.set_time(demo_clock().day_start(day + 2));
    w.env.ok(&[carry_ix(&w.gpu, &poster.pubkey(), day + 1)], &[&poster]);
    assert_eq!(w.next_day(), day + 2);

    // A second index that never posted has nothing to carry.
    let empty = w.env.register_gpu(*b"dEMPTY\0\0", true, demo_clock(), 120, d0());
    w.env.set_time(T0 + 100 * DAY);
    assert_code(w.env.send(&[carry_ix(&empty, &stranger.pubkey(), d0())], &[&stranger]), E::DayNotNext);
}

/// The poster sends bad numbers: a value off the $0.01 tick, below $0.10 or above $1,000 per
/// hour, no values, or 17 values. Every one is refused and nothing is written.
#[test]
fn fix_values_must_be_on_tick_in_range_and_at_most_sixteen() {
    let mut w = World::new();
    let poster = w.env.poster.insecure_clone();
    let day = w.next_day();
    w.env.set_time(demo_clock().day_start(day + 1));
    let cases: [(Vec<u32>, E); 5] = [
        (vec![4_590_000, 4_595_000, 4_600_000], E::ValueOffTick),
        (vec![90_000], E::ValueOutOfRange),
        (vec![P_MAX + TICK], E::ValueOutOfRange),
        (vec![], E::BadValueCount),
        (vec![4_590_000; MAX_VALUES + 1], E::BadValueCount),
    ];
    for (values, err) in cases {
        let ix = w.env.post_fix_ix(&w.gpu, &poster.pubkey(), day, values, 0);
        assert_code(w.env.send(&[ix], &[&poster]), err);
    }
    assert_eq!(w.next_day(), day, "nothing written");
    let ix = w.env.post_fix_ix(&w.gpu, &poster.pubkey(), day, vec![P_MIN, P_MAX, 4_590_000], 0);
    w.env.ok(&[ix], &[&poster]);
}

/// held_mask marks which values were repeated from an earlier day. A mask that marks a fourth
/// value when only three were sent is refused (BadHeldMask). Marking all three is honest: the
/// fix goes in with fresh = 0 and status DEMO.
#[test]
fn a_held_mask_cannot_mark_values_that_were_not_sent() {
    let mut w = World::new();
    let poster = w.env.poster.insecure_clone();
    let day = w.next_day();
    w.env.set_time(demo_clock().day_start(day + 1));
    for mask in [0b1000u16, 0b1111, 0x8000] {
        let ix = w.env.post_fix_ix(&w.gpu, &poster.pubkey(), day, vec![4_590_000; 3], mask);
        assert_code(w.env.send(&[ix], &[&poster]), E::BadHeldMask);
    }
    let ix = w.env.post_fix_ix(&w.gpu, &poster.pubkey(), day, vec![4_590_000; 3], 0b111);
    let logs = w.env.ok(&[ix], &[&poster]);
    let ev = &events::<FixPosted>(&logs)[0];
    assert_eq!((ev.n, ev.fresh, ev.status), (3, 0, FIX_DEMO));
}

// =============================================================================================
// Chainlink CRE (on_report)
// =============================================================================================

/// An attacker creates his OWN state on Chainlink's (permissionless) mock forwarder and pushes
/// a report through it. The forwarder signs with the authority PDA of that state, which is not
/// the one embr configured (NotForwarder). Calling on_report directly, signing the authority
/// slot with his own key, fails the same way. The real path still works.
#[test]
fn on_report_through_a_fake_forwarder_is_refused() {
    let Some(mut c) = CreWorld::new() else { return };
    c.env.set_time(c.clock.day_start(c.day + 1) + 600);
    let attacker = funded(&mut c.env, 1);
    let payload = c.report(c.day, vec![1_000_000; 5], 0);

    let fake_state = Pubkey::new_unique();
    c.add_forwarder_state(fake_state);
    for signer in [attacker.insecure_clone(), c.transmitter.insecure_clone()] {
        let ix = c.forwarder_ix(fake_state, &signer.pubkey(), cre::WF_OWNER, cre::WF_NAME, &payload);
        assert_code(c.env.send(&[ix], &[&signer]), E::NotForwarder);
    }

    let ix = c.direct_on_report_ix(&attacker.pubkey(), payload);
    assert_code(c.env.send(&[ix], &[&attacker]), E::NotForwarder);
    assert_eq!(c.env.gpu_index(&c.gpu).has_first, 0, "no price written");

    let t = c.transmitter.insecure_clone();
    let good = c.report(c.day, vec![5_560_000; 5], 0);
    c.deliver(&t, cre::WF_OWNER, cre::WF_NAME, &good).expect("real forwarder path");
    assert_eq!(c.env.gpu_index(&c.gpu).last_value, 5_560_000);
}

/// A report arrives through the right forwarder and transmitter but from someone else's
/// workflow: a different workflow owner, or the right owner with a different workflow name.
/// Both are refused (BadWorkflow).
#[test]
fn on_report_from_another_workflow_is_refused() {
    let Some(mut c) = CreWorld::new() else { return };
    c.env.set_time(c.clock.day_start(c.day + 1) + 600);
    let t = c.transmitter.insecure_clone();
    let payload = c.report(c.day, vec![1_000_000; 5], 0);
    assert_code(c.deliver(&t, [0xbb; 20], cre::WF_NAME, &payload), E::BadWorkflow);
    assert_code(c.deliver(&t, cre::WF_OWNER, *b"0000000000", &payload), E::BadWorkflow);
    assert_eq!(c.env.gpu_index(&c.gpu).has_first, 0);
}

/// The mock forwarder checks no signatures, so embr pins the transmitter. A stranger who sends
/// a perfectly formed report through the real forwarder state is refused (WrongTransmitter).
#[test]
fn on_report_needs_the_pinned_transmitter() {
    let Some(mut c) = CreWorld::new() else { return };
    c.env.set_time(c.clock.day_start(c.day + 1) + 600);
    let stranger = funded(&mut c.env, 1);
    let payload = c.report(c.day, vec![1_000_000; 5], 0);
    assert_code(c.deliver(&stranger, cre::WF_OWNER, cre::WF_NAME, &payload), E::WrongTransmitter);
    assert_eq!(c.env.gpu_index(&c.gpu).has_first, 0);
}

// =============================================================================================
// Series
// =============================================================================================

/// On Dec 10 2026, on a real (24 h) index, only December and January can be listed. November
/// (already past) and February (after next) are refused (NotListable).
#[test]
fn only_the_current_or_next_month_can_be_listed() {
    let clock = IndexClock { epoch_ts: 0, epoch_day: 0, day_secs: 86_400 };
    let mut env = Env::new(clock.day_start(day_of(2026, 11, 26)));
    env.initialize(1_000_000 * U);
    let gpu = env.register_gpu(*b"H100\0\0\0\0", false, clock, 3_600, day_of(2026, 11, 26));
    env.post_until(&gpu, clock, day_of(2026, 12, 10), 4_590_000);
    env.set_time(clock.day_start(day_of(2026, 12, 10)) + 60);
    let payer = env.admin.insecure_clone();
    let dec = 2026 * 12 + 11;
    for month in [dec - 1, dec + 2] {
        assert_code(env.list_series(&gpu, month, &payer), E::NotListable);
    }
    env.list_series(&gpu, dec, &payer).expect("December");
    env.list_series(&gpu, dec + 1, &payer).expect("January");
}

/// January's band comes from Nov 26 to Nov 30. Just after midnight on Dec 1 the Nov 30 price is
/// not posted yet, so listing January is refused (AnchorsMissing); once it is posted, January
/// lists with a RULE band. A second index that never posted a price cannot even list a SEEDED
/// month: it has no first value to seed from (AnchorsMissing).
#[test]
fn listing_without_the_band_anchors_is_refused() {
    let clock = IndexClock { epoch_ts: 0, epoch_day: 0, day_secs: 86_400 };
    let (nov1, nov30, dec1) = (day_of(2026, 11, 1), day_of(2026, 11, 30), day_of(2026, 12, 1));
    let mut env = Env::new(clock.day_start(nov1));
    env.initialize(1_000_000 * U);
    let gpu = env.register_gpu(*b"H100\0\0\0\0", false, clock, 3_600, nov1);
    env.post_until(&gpu, clock, nov30, 4_590_000);
    env.set_time(clock.day_start(dec1) + 600);
    let payer = env.admin.insecure_clone();
    let (dec, jan) = (2026 * 12 + 11, 2027 * 12);
    assert_code(env.list_series(&gpu, jan, &payer), E::AnchorsMissing);
    env.post_at(&gpu, nov30, 4_590_000, clock.day_start(dec1) + 900);
    let (series, ..) = env.list_series(&gpu, jan, &payer).expect("January after Nov 30 posted");
    assert_eq!(env.account::<Series>(&series).band_grade, BAND_RULE);

    let silent = env.register_gpu(*b"B200\0\0\0\0", false, clock, 3_600, dec1);
    assert_code(env.list_series(&silent, dec, &payer), E::AnchorsMissing);
}

/// Token amounts move in lots of 0.0001 (100 base units); amounts routed through Phoenix in
/// lots of 0.01. mint_pair, redeem_pair, stream_out and settle refuse 150 base units (NotLot),
/// zero (ZeroAmount) and more than 1M tokens (AmountTooLarge); create_intent refuses 0.005
/// (NotTradeLot). The user's tUSD is untouched.
#[test]
fn amounts_must_be_whole_lots() {
    let mut w = World::new();
    let u = w.user(100 * U);
    for (q, err) in [(150, E::NotLot), (0, E::ZeroAmount), (MAX_Q + LOT, E::AmountTooLarge)] {
        assert_code(w.env.send(&[w.pair_ix(&u, false, q)], &[&u.kp]), err);
    }
    w.mint_pair(&u, 2 * U);
    let usd = w.env.balance(&u.usd);
    assert_code(w.env.send(&[w.pair_ix(&u, true, 150)], &[&u.kp]), E::NotLot);
    assert_code(w.env.send(&[w.stream_ix(&u, SIDE_LONG, 150, 1)], &[&u.kp]), E::NotLot);
    assert_code(w.env.send(&[w.stream_ix(&u, SIDE_LONG, 0, 1)], &[&u.kp]), E::ZeroAmount);
    assert_code(w.env.send(&[w.settle_ix(&u, SIDE_LONG, 150)], &[&u.kp]), E::NotLot);
    let ix = w.create_intent_ix(&u, 1, SIDE_LONG, 5_000, TRIGGER_ABOVE, 100_000, 4_700_000, false, T0 + 1_000 * DAY);
    assert_code(w.env.send(&[ix], &[&u.kp]), E::NotTradeLot);
    assert_eq!(w.env.balance(&u.usd), usd);
    assert_eq!((w.env.balance(&u.long), w.env.balance(&u.short)), (2 * U, 2 * U));
}

/// A Long position earns day by day. Claiming twice in a row pays the second time nothing.
/// After one more day, claim_many lists the same position twice in one transaction and still
/// pays that day once. Once the month is final and claimed, the position is closed
/// (PositionClosed).
#[test]
fn claiming_twice_pays_once() {
    let mut w = World::new();
    let u = w.user(100 * U);
    w.mint_pair(&u, 2 * U);
    let pos = w.stream_out(&u, SIDE_LONG, U, 1);
    assert_eq!(w.env.account::<Position>(&pos).paid, 2_250_000, "floor paid up front");

    let dec1 = day_of(2026, 12, 1);
    w.post_until(dec1 + 3, 4_590_000);
    let before = w.env.balance(&u.usd);
    w.env.ok(&[w.claim_ix(&pos, &u.usd)], &[&u.kp]);
    let first = w.env.balance(&u.usd) - before;
    let owed = w.series_state().owed(SIDE_LONG, U).unwrap();
    assert!(first > 0);
    assert_eq!(w.env.account::<Position>(&pos).paid, owed);

    let logs = w.env.ok(&[w.claim_ix(&pos, &u.usd)], &[&u.kp]);
    assert_eq!(events::<Claimed>(&logs)[0].amount, 0, "second claim pays nothing");
    assert_eq!(w.env.balance(&u.usd) - before, first);

    w.post_until(dec1 + 4, 4_800_000);
    let before = w.env.balance(&u.usd);
    let logs = w.env.ok(&[w.claim_many_ix(&[(pos, u.usd), (pos, u.usd)])], &[&u.kp]);
    let owed_now = w.series_state().owed(SIDE_LONG, U).unwrap();
    let amounts: Vec<u64> = events::<Claimed>(&logs).iter().map(|e| e.amount).collect();
    assert_eq!(amounts, vec![owed_now - owed, 0], "one day paid once");
    assert_eq!(w.env.balance(&u.usd) - before, owed_now - owed);

    w.post_until(day_of(2027, 1, 1), 4_590_000);
    w.env.ok(&[w.claim_ix(&pos, &u.usd)], &[&u.kp]);
    assert!(w.env.account::<Position>(&pos).closed);
    assert_code(w.env.send(&[w.claim_ix(&pos, &u.usd)], &[&u.kp]), E::PositionClosed);
}

/// The keeper pays everyone with one claim_many. One pair is wrong (Alice's position with Bob's
/// tUSD account as payee) and one points at an account that does not exist. Those pairs are
/// skipped, Bob is still paid, and Alice's position is untouched. Claiming Alice's position to
/// a wrong account directly is refused (BadAccount).
#[test]
fn claim_many_skips_a_bad_payee_and_still_pays_the_rest() {
    let mut w = World::new();
    let alice = w.user(100 * U);
    let bob = w.user(100 * U);
    w.mint_pair(&alice, U);
    w.mint_pair(&bob, U);
    let pa = w.stream_out(&alice, SIDE_LONG, U, 1);
    let pb = w.stream_out(&bob, SIDE_LONG, U, 1);
    w.post_until(day_of(2026, 12, 1) + 5, 4_590_000);

    let (alice_usd, bob_usd) = (w.env.balance(&alice.usd), w.env.balance(&bob.usd));
    let ghost = Pubkey::new_unique();
    let ix = w.claim_many_ix(&[(pa, bob.usd), (ghost, alice.usd), (pb, bob.usd)]);
    w.env.ok(&[ix], &[&w.cranker.insecure_clone()]);
    let owed = w.series_state().owed(SIDE_LONG, U).unwrap();
    assert_eq!(w.env.balance(&bob.usd) - bob_usd, owed - 2_250_000, "Bob paid");
    assert_eq!(w.env.balance(&alice.usd), alice_usd, "Alice's pair skipped");
    assert_eq!(w.env.account::<Position>(&pa).paid, 2_250_000);

    assert_code(w.env.send(&[w.claim_ix(&pa, &bob.usd)], &[&bob.kp]), E::BadAccount);
    w.env.ok(&[w.claim_ix(&pa, &alice.usd)], &[&alice.kp]);
    assert_eq!(w.env.balance(&alice.usd) - alice_usd, owed - 2_250_000);
}

/// Settling Long and Short tokens for cash only opens once the month is final. Mid-month it is
/// refused (MonthNotFinal); with every December price posted but the series not yet synced it
/// is still refused; after a sync it pays the final value.
#[test]
fn settle_before_the_month_is_final_is_refused() {
    let mut w = World::new();
    let u = w.user(100 * U);
    w.mint_pair(&u, 2 * U);
    w.post_until(day_of(2026, 12, 15), 4_590_000);
    assert_code(w.env.send(&[w.settle_ix(&u, SIDE_LONG, U)], &[&u.kp]), E::MonthNotFinal);
    w.post_until(day_of(2027, 1, 1), 4_590_000);
    assert_code(w.env.send(&[w.settle_ix(&u, SIDE_SHORT, U)], &[&u.kp]), E::MonthNotFinal);
    assert_eq!(w.env.balance(&u.long), 2 * U);

    w.env.ok(&[w.sync_ix(SYNC_ALL)], &[&u.kp]);
    let s = w.series_state();
    assert!(s.is_final());
    let before = w.env.balance(&u.usd);
    w.env.ok(&[w.settle_ix(&u, SIDE_LONG, U)], &[&u.kp]);
    assert_eq!(w.env.balance(&u.usd) - before, s.settle_value(SIDE_LONG, U).unwrap());
}

/// Every December price is posted, but nobody has synced the series, so on its own account it
/// still looks open (k < N). Every way of buying into the month syncs first and refuses:
/// stream_out, create_intent, execute_intent, agent_trade and approve_trade (MonthFinal); once
/// synced, request_approval refuses too. Nothing is bought and every escrow is whole.
#[test]
fn a_final_month_refuses_every_trade_path_after_sync() {
    let mut w = World::new();
    let u = w.user(200 * U);
    let agent = funded(&mut w.env, 1);
    let far = T0 + 10_000 * DAY;
    w.mint_pair(&u, 2 * U);
    let intent = w.create_intent(&u, 1, SIDE_LONG, 4 * U, TRIGGER_ABOVE, 100_000, 4_700_000, false, far);
    w.create_allowance(&u, &agent.pubkey(), 50 * U, 20 * U, 5, far);
    let approval = w.request_approval(&agent, &u, 1, SIDE_LONG, U, 4_700_000, false, far);
    let escrow = w.env.balance(&w.env.exec_usd);

    w.post_until(day_of(2027, 1, 1), 4_590_000);
    assert!(!w.series_state().is_final(), "stored series is still unsynced");

    assert_code(w.env.send(&[w.stream_ix(&u, SIDE_LONG, U, 7)], &[&u.kp]), E::MonthFinal);
    let ix = w.create_intent_ix(&u, 2, SIDE_LONG, U, TRIGGER_ABOVE, 100_000, 4_700_000, false, far);
    assert_code(w.env.send(&[ix], &[&u.kp]), E::MonthFinal);
    assert_code(w.execute(&u, &intent), E::MonthFinal);
    assert_code(w.agent_trade(&agent, &u, SIDE_LONG, U, 4_700_000, false, 2), E::MonthFinal);
    let ix = w.approve_ix(&u.key(), &u, &agent.pubkey(), &approval);
    assert_code(w.env.send(&[ix], &[&u.kp]), E::MonthFinal);

    w.env.ok(&[w.sync_ix(SYNC_ALL)], &[&u.kp]);
    let ix = w.request_approval_ix(&agent, &u, 2, SIDE_LONG, U, 4_700_000, false, far);
    assert_code(w.env.send(&[ix], &[&agent]), E::MonthFinal);

    assert_eq!(w.env.balance(&u.long), 2 * U, "nothing bought");
    assert_eq!(w.env.balance(&w.env.exec_usd), escrow, "escrows whole");
    assert!(w.env.exists(&intent) && w.env.exists(&approval));
}

/// The series is synced through Dec 10 ($5.00 that day) and then nobody touches it while the
/// index runs on for more than 96 days at $6.00. The ring has overwritten Dec 11 to Dec 13, so
/// a late sync cannot read them: those days are FORCED at the last applied value ($5.00), the
/// rest read $6.00. The Long holder is paid from exactly that sum.
#[test]
fn ring_overrun_forces_lost_days_to_the_last_applied_value() {
    let mut w = World::new();
    let u = w.user(100 * U);
    w.mint_pair(&u, U);
    let pos = w.stream_out(&u, SIDE_LONG, U, 1);
    let (dec10, dec11) = (day_of(2026, 12, 10), day_of(2026, 12, 11));
    w.post_until(dec10, 4_590_000);
    w.post_until(dec11, 5_000_000);
    w.env.ok(&[w.sync_ix(SYNC_ALL)], &[&u.kp]);
    let s = w.series_state();
    assert_eq!((s.k, s.last_x), (10, 5_000_000));

    w.post_until(dec11 + RING as u32 + 3, 6_000_000);
    let g = w.env.gpu_index(&w.gpu);
    assert!(g.slot(dec11).day > dec11, "Dec 11 overwritten in the ring");
    let logs = w.env.ok(&[w.sync_ix(SYNC_ALL)], &[&u.kp]);
    let applied = events::<FixApplied>(&logs);
    assert_eq!(applied.len(), 21);
    for (i, a) in applied.iter().enumerate() {
        let (x, forced) = if i < 3 { (5_000_000, true) } else { (6_000_000, false) };
        assert_eq!((a.day, a.x, a.forced), (dec11 + i as u32, x, forced), "day {}", a.day);
    }
    let s = w.series_state();
    assert_eq!((s.k, s.s), (31, 9 * 4_590_000 + 5_000_000 + 3 * 5_000_000 + 18 * 6_000_000));

    let before = w.env.balance(&u.usd);
    w.env.ok(&[w.claim_ix(&pos, &u.usd)], &[&u.kp]);
    assert_eq!(w.env.balance(&u.usd) - before, s.settle_value(SIDE_LONG, U).unwrap() - 2_250_000);
}

// =============================================================================================
// Trading through Phoenix: intents
// =============================================================================================

/// "Buy 4 Long if the price goes above $4.50." The newest price ($4.59) already is above, but
/// it is old news: an intent only fires on a price posted after it was made (FixTooOld). The
/// next price, $4.40, does not meet it (IntentNotTriggered). The one after, $4.60, fires.
#[test]
fn an_intent_fires_only_on_a_later_fix_that_meets_it() {
    let mut w = World::new();
    let u = w.user(100 * U);
    let intent = w.create_intent(&u, 1, SIDE_LONG, 4 * U, TRIGGER_ABOVE, 4_500_000, 4_650_000, false, T0 + 1_000 * DAY);
    assert_code(w.execute(&u, &intent), E::FixTooOld);
    let nd = w.next_day();
    w.post_until(nd + 1, 4_400_000);
    assert_code(w.execute(&u, &intent), E::IntentNotTriggered);
    assert_eq!(w.env.balance(&u.long), 0);
    w.post_until(nd + 2, 4_600_000);
    let logs = w.execute(&u, &intent).expect("fires on $4.60");
    assert_eq!(events::<IntentExecuted>(&logs)[0].fix_value, 4_600_000);
    assert_eq!(w.env.balance(&u.long), 4 * U);
}

/// An intent that runs out of time can no longer fire (IntentExpired), cannot be expired early
/// (IntentNotExpired), and a stranger cannot cancel it (NotOwner). Anyone may expire it after
/// the deadline, which refunds the owner's escrow in full.
#[test]
fn an_expired_intent_cannot_fire_and_refunds_in_full() {
    let mut w = World::new();
    let u = w.user(100 * U);
    let stranger = funded(&mut w.env, 1);
    let expiry = w.env.now() + 3 * DAY;
    let intent = w.create_intent(&u, 1, SIDE_LONG, 4 * U, TRIGGER_ABOVE, 100_000, 4_650_000, false, expiry);
    assert_eq!(w.env.balance(&u.usd), 100 * U - 18_600_000);

    assert_code(w.env.send(&[w.expire_intent_ix(&u, &intent)], &[&stranger]), E::IntentNotExpired);
    let stranger_usd = w.env.put_token_account(w.env.usd_mint, stranger.pubkey());
    let cancel = w.cancel_intent_ix(&stranger.pubkey(), &stranger_usd, &intent, &u.key());
    assert_code(w.env.send(&[cancel], &[&stranger]), E::NotOwner);

    let nd = w.next_day();
    w.post_until(nd + 4, 4_590_000);
    assert!(w.env.now() >= expiry);
    assert_code(w.execute(&u, &intent), E::IntentExpired);
    w.env.ok(&[w.expire_intent_ix(&u, &intent)], &[&stranger]);
    assert!(!w.env.exists(&intent));
    assert_eq!(w.env.balance(&u.usd), 100 * U, "escrow refunded in full");
    assert_eq!(w.env.balance(&w.env.exec_usd), 0);
    assert_eq!(w.env.balance(&u.long), 0);
}

/// An attacker opens his own Phoenix market with the same Long and tUSD mints and rests an ask
/// at the victim's max price. The intent, an agent trade and an approval are all pointed at it;
/// every path refuses (BadMarket) because the series pins its own markets. The admin cannot
/// set the Short market as the Long one either (BadMarket). Escrow stays whole.
#[test]
fn a_look_alike_phoenix_market_is_refused() {
    let mut w = World::new();
    let u = w.user(200 * U);
    let attacker = w.user(100 * U);
    let fake = create_market(&mut w.env, &attacker.kp, &w.long_mint);
    let mk = w.maker.key();
    approve_seat(&mut w.env, &attacker.kp, &fake, &mk);
    let (m_long, m_usd, long_mint, usd) = (w.maker.long, w.maker.usd, w.long_mint, w.env.usd_mint);
    let maker = w.maker.kp.insecure_clone();
    w.env.ok(
        &[common::phoenix::place_multiple_post_only(&fake.market, &mk, &m_long, &m_usd, &long_mint, &usd, &[], &[(465, 500)])],
        &[&maker],
    );

    let intent = w.create_intent(&u, 1, SIDE_LONG, 4 * U, TRIGGER_ABOVE, 100_000, 4_650_000, false, T0 + 1_000 * DAY);
    let nd = w.next_day();
    w.post_until(nd + 1, 4_590_000);
    let cranker = w.cranker.insecure_clone();
    let ix = w.exec_intent_ix(&u, &intent, fake);
    assert_code(w.env.send(&[ix], &[&cranker]), E::BadMarket);

    let agent = funded(&mut w.env, 1);
    let now = w.env.now();
    w.create_allowance(&u, &agent.pubkey(), 50 * U, 20 * U, 5, now + UTC_DAY);
    let ix = w.agent_trade_ix(&agent.pubkey(), &u, SIDE_LONG, U, 4_650_000, false, 9, fake);
    assert_code(w.env.send(&[ix], &[&agent]), E::BadMarket);
    let approval = w.request_approval(&agent, &u, 1, SIDE_LONG, 4 * U, 4_650_000, false, now + 1_000);
    let ix = w.approve_ix_on(&u.key(), &u, &agent.pubkey(), &approval, fake);
    assert_code(w.env.send(&[ix], &[&u.kp]), E::BadMarket);

    let admin = w.env.admin.insecure_clone();
    let ix = w.set_markets_ix(&admin.pubkey(), w.short_mkt.market, w.short_mkt.market);
    assert_code(w.env.send(&[ix], &[&admin]), E::BadMarket);

    assert_eq!(w.env.balance(&u.long), 0);
    assert_eq!(w.env.balance(&w.env.exec_usd), 18_600_000 + 50 * U);
}

// =============================================================================================
// Trading through Phoenix: AI agents
// =============================================================================================

/// The owner gives an agent a $30 pocket: at most $20 a trade, 2 trades a day, for 3 days.
/// The agent tries a $23.25 trade (CapExceeded), trades $18.40, tries $13.95 with $11.60 left
/// (EscrowShort), trades $9.20, tries a third trade that day (TradesPerDayExceeded), trades
/// again the next day, and after the end time is refused (AllowanceExpired).
#[test]
fn an_agent_is_held_to_its_cap_daily_count_budget_and_end_time() {
    let mut w = World::new();
    let owner = w.user(100 * U);
    let agent = funded(&mut w.env, 1);
    let end_ts = w.env.now() + 3 * UTC_DAY;
    let allowance = w.create_allowance(&owner, &agent.pubkey(), 30 * U, 20 * U, 2, end_ts);

    assert_code(w.agent_trade(&agent, &owner, SIDE_LONG, 5 * U, 4_650_000, false, 1), E::CapExceeded);
    w.agent_trade(&agent, &owner, SIDE_LONG, 4 * U, 4_650_000, false, 2).expect("$18.40");
    assert_eq!(w.env.account::<AgentAllowance>(&allowance).escrow, 11_600_000);
    assert_code(w.agent_trade(&agent, &owner, SIDE_LONG, 3 * U, 4_650_000, false, 3), E::EscrowShort);
    w.agent_trade(&agent, &owner, SIDE_LONG, 2 * U, 4_650_000, false, 4).expect("$9.20");
    assert_code(w.agent_trade(&agent, &owner, SIDE_LONG, U / 10, 4_650_000, false, 5), E::TradesPerDayExceeded);

    let al: AgentAllowance = w.env.account(&allowance);
    assert_eq!((al.spent, al.escrow, al.trades_today), (27_600_000, 2_400_000, 2));
    w.env.set_time(al.day_start_ts + UTC_DAY + 5);
    w.agent_trade(&agent, &owner, SIDE_LONG, U / 2, 4_650_000, false, 6).expect("next day");
    w.env.set_time(end_ts);
    assert_code(w.agent_trade(&agent, &owner, SIDE_LONG, U / 10, 4_650_000, false, 7), E::AllowanceExpired);

    let al: AgentAllowance = w.env.account(&allowance);
    assert_eq!((al.spent, al.escrow), (29_900_000, 100_000));
    assert_eq!(w.env.balance(&owner.long), 6 * U + U / 2, "every token went to the owner");
    assert_eq!(w.env.balance(&owner.usd), 70 * U, "the owner's wallet only paid the pocket");
}

/// The agent asks the owner to approve a trade above its cap. The agent cannot approve its
/// own request. The owner approves once and the tokens arrive; sending the same approval again
/// fails (the Approval is closed), and approving another request twice inside ONE transaction
/// reverts the whole transaction.
#[test]
fn an_approval_cannot_be_replayed() {
    let mut w = World::new();
    let owner = w.user(200 * U);
    let agent = funded(&mut w.env, 1);
    let now = w.env.now();
    let allowance = w.create_allowance(&owner, &agent.pubkey(), 100 * U, 5 * U, 1, now + 10 * UTC_DAY);
    let a1 = w.request_approval(&agent, &owner, 1, SIDE_LONG, 4 * U, 4_650_000, false, now + 1_000);

    let ix = w.approve_ix(&agent.pubkey(), &owner, &agent.pubkey(), &a1);
    assert!(w.env.send(&[ix], &[&agent]).is_err(), "agent cannot approve itself");
    let approve = w.approve_ix(&owner.key(), &owner, &agent.pubkey(), &a1);
    w.env.ok(std::slice::from_ref(&approve), &[&owner.kp]);
    assert_eq!(w.env.balance(&owner.long), 4 * U);
    assert!(!w.env.exists(&a1));
    assert_raw_code(w.env.send(&[approve], &[&owner.kp]), ACCOUNT_NOT_INITIALIZED);

    let a2 = w.request_approval(&agent, &owner, 2, SIDE_LONG, U, 4_650_000, false, now + 1_000);
    let ix = w.approve_ix(&owner.key(), &owner, &agent.pubkey(), &a2);
    assert!(w.env.send(&[ix.clone(), ix.clone()], &[&owner.kp]).is_err());
    assert_eq!(w.env.balance(&owner.long), 4 * U, "the double approve bought nothing");
    assert!(w.env.exists(&a2));
    w.env.ok(&[ix], &[&owner.kp]);
    assert_eq!(w.env.balance(&owner.long), 5 * U);
    let al: AgentAllowance = w.env.account(&allowance);
    assert_eq!((al.spent, al.escrow), (23_000_000, 77_000_000));
}

// =============================================================================================
// Faucet
// =============================================================================================

/// The faucet gives 1,000 tUSD a day per wallet and 3,500 tUSD in total. Alice drips, tries
/// again at once (FaucetCooldown), Bob drips, Alice drips again a day later, and Carol finds the
/// faucet empty (FaucetCapReached); the admin's float mint counts against the same cap. Only a
/// faucet operator can sign a drip (NotFaucetOperator).
#[test]
fn the_faucet_enforces_cooldown_and_a_global_cap() {
    let mut env = Env::new(T0);
    env.initialize(3_500 * U);
    let admin = env.admin.insecure_clone();
    let ix = env.set_roles_ix(&admin.pubkey(), Pubkey::default(), Pubkey::default(), [0; 20], [0; 10]);
    env.ok(&[ix], &[&admin]);
    let op = env.operator.insecure_clone();
    let (alice, bob, carol) = (Keypair::new().pubkey(), Keypair::new().pubkey(), Keypair::new().pubkey());
    let stranger = funded(&mut env, 1);

    assert_code(env.send(&[faucet_ix(&env, &stranger.pubkey(), &alice)], &[&stranger]), E::NotFaucetOperator);
    env.ok(&[faucet_ix(&env, &op.pubkey(), &alice)], &[&op]);
    assert_code(env.send(&[faucet_ix(&env, &op.pubkey(), &alice)], &[&op]), E::FaucetCooldown);
    env.ok(&[faucet_ix(&env, &op.pubkey(), &bob)], &[&op]);
    env.set_time(T0 + 86_399);
    assert_code(env.send(&[faucet_ix(&env, &op.pubkey(), &alice)], &[&op]), E::FaucetCooldown);
    env.set_time(T0 + 86_400);
    env.ok(&[faucet_ix(&env, &op.pubkey(), &alice)], &[&op]);
    assert_code(env.send(&[faucet_ix(&env, &op.pubkey(), &carol)], &[&op]), E::FaucetCapReached);
    let float = env.put_token_account(env.usd_mint, admin.pubkey());
    assert_code(env.send(&[mint_float_ix(&env, &admin.pubkey(), &float, 501 * U)], &[&admin]), E::FaucetCapReached);
    env.ok(&[mint_float_ix(&env, &admin.pubkey(), &float, 500 * U)], &[&admin]);

    let cfg: Config = env.account(&env.config);
    assert_eq!(cfg.faucet_dripped, 3_500 * U);
    let ata = |w: &Pubkey| anchor_spl::associated_token::get_associated_token_address(w, &env.usd_mint);
    assert_eq!((env.balance(&ata(&alice)), env.balance(&ata(&bob))), (2_000 * U, 1_000 * U));
    assert!(!env.exists(&ata(&carol)));
}
