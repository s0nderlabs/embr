//! Interface v0 plumbing test: drives the built program (target/deploy/embr.so) through
//! LiteSVM. Covers admin setup (upgrade-authority gate, roles, faucet params), the daily index
//! (post with held values, carry, errors), listing windows, a demo-clock series (list,
//! mint/redeem pair, stream_out, claim, claim_many, unstream, sync, settle), the faucet, intent
//! escrow and the agent allowance lifecycle.
//! Run with `anchor build && cargo test -p embr`.
mod common;

use {
    anchor_lang::{
        solana_program::{instruction::Instruction, pubkey::Pubkey},
        InstructionData, Space, ToAccountMetas,
    },
    anchor_spl::{associated_token, token::spl_token},
    common::*,
    embr::{constants::*, error::EmbrError, state::*},
    litesvm::LiteSVM,
    solana_account::Account,
    solana_keypair::Keypair,
    solana_signer::Signer,
};

const T0: i64 = 1_800_000_000;
const DAY: i64 = 600; // demo clock: 10-minute days
const DRIP: u64 = 1_000 * U;
const GPU_ID: [u8; 8] = *b"dH100\0\0\0";

fn d0() -> u32 {
    embr_math::days_from_civil(2026, 11, 1).unwrap() as u32
}

fn demo_clock() -> IndexClock {
    IndexClock { epoch_ts: T0, epoch_day: d0(), day_secs: DAY as u32 }
}

/// Initialized program, roles set, demo index registered at d0. Returns (env, gpu).
fn demo_env() -> (Env, Pubkey) {
    let mut env = Env::new(T0);
    env.initialize(1_000_000 * U);
    let admin = env.admin.insecure_clone();
    let ix = env.set_roles_ix(&admin.pubkey(), Pubkey::new_unique(), Pubkey::new_unique(), [1; 20], *b"embr-fix\0\0");
    env.ok(&[ix], &[&admin]);
    let gpu = env.register_gpu(GPU_ID, true, demo_clock(), 120, d0());
    (env, gpu)
}

fn faucet_ix(env: &Env, user: &Pubkey) -> Instruction {
    Instruction::new_with_bytes(
        embr::id(),
        &embr::instruction::Faucet {}.data(),
        embr::accounts::Faucet {
            operator: env.operator.pubkey(),
            rent_payer: env.operator.pubkey(),
            config: env.config,
            recipient: *user,
            faucet_user: pda(&[DRIP_SEED, user.as_ref()]),
            usd_mint: env.usd_mint,
            recipient_usd: associated_token::get_associated_token_address(user, &env.usd_mint),
            token_program: spl_token::ID,
            associated_token_program: associated_token::ID,
            system_program: anchor_lang::system_program::ID,
        }
        .to_account_metas(None),
    )
}

#[test]
fn print_account_sizes() {
    let svm = LiteSVM::new();
    let sizes = [
        ("Config", 8 + Config::INIT_SPACE),
        ("GpuIndex", 8 + GPU_INDEX_SPACE),
        ("Series", 8 + Series::INIT_SPACE),
        ("Position", 8 + Position::INIT_SPACE),
        ("Exec", 8 + Exec::INIT_SPACE),
        ("Intent", 8 + Intent::INIT_SPACE),
        ("AgentAllowance", 8 + AgentAllowance::INIT_SPACE),
        ("Approval", 8 + Approval::INIT_SPACE),
        ("FaucetUser", 8 + FaucetUser::INIT_SPACE),
    ];
    for (name, size) in sizes {
        let rent = svm.minimum_balance_for_rent_exemption(size);
        println!("{name:16} {size:5} bytes  rent {rent:>10} lamports ({:.6} SOL)", rent as f64 / 1e9);
    }
    assert_eq!(core::mem::size_of::<Fix>(), 56);
    assert_eq!(RING, 96);
    assert_eq!(8 + GPU_INDEX_SPACE, 5_608, "GpuIndex must stay under 10 KB");
}

#[test]
fn initialize_needs_upgrade_authority() {
    let mut env = Env::new(T0);
    let stranger = Keypair::new();
    env.svm.airdrop(&stranger.pubkey(), SOL).unwrap();
    let ix = env.initialize_ix(&stranger.pubkey(), 1_000 * U);
    env.fails(&[ix], &[&stranger], code(EmbrError::NotUpgradeAuthority));
    // Any Phoenix program other than PHOENIX_PROGRAM_ID is refused (the Swap CPI uses the
    // constant, so a different config value would only make every trade fail).
    let admin = env.admin.insecure_clone();
    let mut ix = env.initialize_ix(&admin.pubkey(), 1_000 * U);
    ix.data = embr::instruction::Initialize {
        params: embr::InitializeParams {
            drip_amount: 1_000 * U,
            drip_lamports: SOL / 10,
            drip_period_secs: 86_400,
            faucet_cap_total: 1_000 * U,
            phoenix_program: Pubkey::new_unique(),
        },
    }
    .data();
    env.fails(&[ix], &[&admin], code(EmbrError::BadParams));
    env.initialize(1_000 * U);
    let cfg: Config = env.account(&env.config);
    assert_eq!(cfg.admin, env.admin.pubkey());
    assert_eq!(cfg.usd_mint, env.usd_mint);
    assert_eq!(cfg.phoenix_program, PHOENIX_PROGRAM_ID);
    assert_eq!(cfg.cre_transmitter, Pubkey::default());
    assert_eq!(env.balance(&env.exec_usd), 0);
}

#[test]
fn admin_and_index_plumbing() {
    let mut env = Env::new(T0);
    env.initialize(1_000_000 * U);

    // set_roles: admin only; a workflow name needs a workflow owner.
    let stranger = Keypair::new();
    env.svm.airdrop(&stranger.pubkey(), SOL).unwrap();
    let transmitter = Pubkey::new_unique();
    let ix = env.set_roles_ix(&stranger.pubkey(), Pubkey::new_unique(), transmitter, [1; 20], *b"embr-fix\0\0");
    env.fails(&[ix], &[&stranger], code(EmbrError::NotAdmin));
    let admin = env.admin.insecure_clone();
    let ix = env.set_roles_ix(&admin.pubkey(), Pubkey::new_unique(), transmitter, [0; 20], *b"embr-fix\0\0");
    env.fails(&[ix], &[&admin], code(EmbrError::BadParams));
    let ix = env.set_roles_ix(&admin.pubkey(), Pubkey::new_unique(), transmitter, [1; 20], *b"embr-fix\0\0");
    env.ok(&[ix], &[&admin]);
    let cfg: Config = env.account(&env.config);
    assert_eq!(cfg.faucet_operators[0], env.operator.pubkey());
    assert_eq!(cfg.cre_transmitter, transmitter);
    assert_eq!(&cfg.cre_workflow_name, b"embr-fix\0\0");

    // set_faucet_params: admin only, period > 0.
    let config = env.config;
    let fp = |signer: &Pubkey, period: u32| {
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::SetFaucetParams {
                drip_amount: 500 * U,
                drip_lamports: SOL / 20,
                drip_period_secs: period,
                faucet_cap_total: 2_000_000 * U,
            }
            .data(),
            embr::accounts::SetFaucetParams { admin: *signer, config }.to_account_metas(None),
        )
    };
    env.fails(&[fp(&stranger.pubkey(), 60)], &[&stranger], code(EmbrError::NotAdmin));
    env.fails(&[fp(&admin.pubkey(), 0)], &[&admin], code(EmbrError::BadParams));
    env.ok(&[fp(&admin.pubkey(), 60)], &[&admin]);
    let cfg: Config = env.account(&env.config);
    assert_eq!(
        (cfg.drip_amount, cfg.drip_lamports, cfg.drip_period_secs, cfg.faucet_cap_total),
        (500 * U, SOL / 20, 60, 2_000_000 * U)
    );

    let gpu = env.register_gpu(GPU_ID, true, demo_clock(), 120, d0());
    let g = env.gpu_index(&gpu);
    assert_eq!(g.next_day, d0());
    assert_eq!(g.has_first, 0);
    assert_eq!(g.demo, 1);

    let poster = env.poster.insecure_clone();
    let d0 = d0();
    let post = |env: &Env, who: &Pubkey, day: u32, values: Vec<u32>, held: u16| env.post_fix_ix(&gpu, who, day, values, held);
    // Day d0 has not ended at T0.
    let ix = post(&env, &poster.pubkey(), d0, vec![4_590_000; 5], 0);
    env.fails(&[ix], &[&poster], code(EmbrError::DayNotEnded));
    env.set_time(T0 + DAY);
    let ix = post(&env, &poster.pubkey(), d0 + 1, vec![4_590_000; 5], 0);
    env.fails(&[ix], &[&poster], code(EmbrError::DayNotNext));
    let ix = post(&env, &stranger.pubkey(), d0, vec![4_590_000; 5], 0);
    env.fails(&[ix], &[&stranger], code(EmbrError::NotPoster));
    let ix = post(&env, &poster.pubkey(), d0, vec![4_590_001], 0);
    env.fails(&[ix], &[&poster], code(EmbrError::ValueOffTick));
    let ix = post(&env, &poster.pubkey(), d0, vec![], 0);
    env.fails(&[ix], &[&poster], code(EmbrError::BadValueCount));
    let ix = post(&env, &poster.pubkey(), d0, vec![10_000], 0);
    env.fails(&[ix], &[&poster], code(EmbrError::ValueOutOfRange));
    // held_mask bits beyond the value count are refused.
    let ix = post(&env, &poster.pubkey(), d0, vec![4_590_000; 5], 0b10_0000);
    env.fails(&[ix], &[&poster], code(EmbrError::BadHeldMask));

    // Good post, 5 values with one HELD -> fresh 4 -> DEGRADED, median 4.59.
    let ix = post(&env, &poster.pubkey(), d0, vec![4_600_000, 4_590_000, 4_580_000, 4_590_000, 4_700_000], 0b1_0000);
    let logs = env.ok(&[ix], &[&poster]);
    let ev = events::<embr::events::FixPosted>(&logs);
    assert_eq!(ev.len(), 1);
    assert_eq!((ev[0].n, ev[0].fresh, ev[0].held_mask, ev[0].status), (5, 4, 0b1_0000, FIX_DEGRADED));
    let g = env.gpu_index(&gpu);
    let f = g.ring[d0 as usize % RING];
    assert_eq!((f.day, f.value, f.status, f.flags, f.n, f.fresh), (d0, 4_590_000, FIX_DEGRADED, 0, 5, 4));
    assert_eq!((g.has_first, g.first_value, g.next_day, g.last_value), (1, 4_590_000, d0 + 1, 4_590_000));

    // Even count, late: [4.60, 4.59, 4.61, 4.62] -> floor mean 4.605 -> 4.61; 4 fresh = DEGRADED, LATE.
    env.set_time(T0 + 2 * DAY + 121);
    let ix = post(&env, &poster.pubkey(), d0 + 1, vec![4_600_000, 4_590_000, 4_610_000, 4_620_000], 0);
    env.ok(&[ix], &[&poster]);
    let f = env.gpu_index(&gpu).ring[(d0 + 1) as usize % RING];
    assert_eq!((f.value, f.status, f.flags, f.n, f.fresh), (4_610_000, FIX_DEGRADED, FLAG_LATE, 4, 4));

    // carry_fix: a stranger must wait for the grace period, a poster need not.
    env.set_time(T0 + 3 * DAY + 10);
    let carry = |caller: &Pubkey, day: u32| {
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::CarryFix { day }.data(),
            embr::accounts::CarryFix { caller: *caller, gpu_index: gpu }.to_account_metas(None),
        )
    };
    env.fails(&[carry(&stranger.pubkey(), d0 + 2)], &[&stranger], code(EmbrError::GraceNotOver));
    env.set_time(T0 + 3 * DAY + 121);
    env.ok(&[carry(&stranger.pubkey(), d0 + 2)], &[&stranger]);
    let g = env.gpu_index(&gpu);
    let f = g.ring[(d0 + 2) as usize % RING];
    assert_eq!((f.day, f.value, f.status, f.n, f.fresh), (d0 + 2, 4_610_000, FIX_CARRIED, 0, 0));
    assert_eq!(g.next_day, d0 + 3);
    // A carried day can never be rewritten.
    let ix = post(&env, &poster.pubkey(), d0 + 2, vec![4_590_000], 0);
    env.fails(&[ix], &[&poster], code(EmbrError::DayNotNext));

    // 7 values, 3 HELD -> fresh 4 -> DEGRADED; 7 values, 5 HELD -> fresh 2 -> DEMO.
    env.set_time(T0 + 4 * DAY);
    let ix = post(&env, &poster.pubkey(), d0 + 3, vec![4_590_000; 7], 0b111);
    env.ok(&[ix], &[&poster]);
    assert_eq!(env.gpu_index(&gpu).ring[(d0 + 3) as usize % RING].status, FIX_DEGRADED);
    env.set_time(T0 + 5 * DAY);
    let ix = post(&env, &poster.pubkey(), d0 + 4, vec![4_590_000; 7], 0b1_1111);
    env.ok(&[ix], &[&poster]);
    let f = env.gpu_index(&gpu).ring[(d0 + 4) as usize % RING];
    assert_eq!((f.status, f.n, f.fresh), (FIX_DEMO, 7, 2));
    // 16 values, all fresh -> FULL (mask of a full 16-value fix).
    env.set_time(T0 + 6 * DAY);
    let ix = post(&env, &poster.pubkey(), d0 + 5, vec![4_590_000; 16], 0);
    env.ok(&[ix], &[&poster]);
    assert_eq!(env.gpu_index(&gpu).ring[(d0 + 5) as usize % RING].status, FIX_FULL);
}

/// Review finding: with daily posts through Jan 29, listing January on Jan 30 needs anchors
/// Nov 26..30, 65 days back. A 96-day ring keeps them.
#[test]
fn current_month_listable_on_its_last_days() {
    let clock = IndexClock { epoch_ts: 0, epoch_day: 0, day_secs: 86_400 };
    let nov26 = embr_math::days_from_civil(2026, 11, 26).unwrap() as u32;
    let jan30 = embr_math::days_from_civil(2027, 1, 30).unwrap() as u32;
    let mut env = Env::new(clock.day_start(nov26));
    env.initialize(1_000_000 * U);
    let gpu = env.register_gpu(*b"H100\0\0\0\0", false, clock, 3_600, nov26);
    env.post_until(&gpu, clock, jan30, 4_590_000);
    env.set_time(clock.day_start(jan30) + 60);
    let payer = env.admin.insecure_clone();
    let jan = 2027 * 12;
    let (series, ..) = env.list_series(&gpu, jan, &payer).expect("Jan listable on Jan 30");
    let s: Series = env.account(&series);
    assert_eq!((s.band_grade, s.floor, s.cap, s.x0), (BAND_RULE, 2_250_000, 9_200_000, 4_590_000));
    // Feb (next month) too; March is not listable on a real index.
    env.list_series(&gpu, jan + 1, &payer).expect("Feb listable");
    let e = env.list_series(&gpu, jan + 2, &payer).unwrap_err();
    assert!(e.contains(&format!("Custom({})", code(EmbrError::NotListable))), "{e}");
    // A past month (Dec) is not listable on a real index.
    let e = env.list_series(&gpu, jan - 1, &payer).unwrap_err();
    assert!(e.contains(&format!("Custom({})", code(EmbrError::NotListable))), "{e}");
}

/// Demo indexes may list an older month only while its anchors are still in the ring.
#[test]
fn demo_listing_window_follows_the_ring() {
    let (mut env, gpu) = demo_env();
    let d0 = d0(); // Nov 1 2026
    let payer = env.admin.insecure_clone();
    // Post through Mar 4 2027 (124 days): Dec's anchors (Oct 27..31) were never posted, so
    // Dec is SEEDED; Jan's anchors (Nov 26..30) were overwritten once day Nov 26 + 96 was posted.
    let mar5 = embr_math::days_from_civil(2027, 3, 5).unwrap() as u32;
    env.post_until(&gpu, demo_clock(), mar5, 4_590_000);
    assert!(env.gpu_index(&gpu).next_day > d0 + 25 + RING as u32);
    let jan = 2027 * 12;
    let e = env.list_series(&gpu, jan, &payer).unwrap_err();
    assert!(e.contains(&format!("Custom({})", code(EmbrError::NotListable))), "{e}");
    // Feb's anchors (Dec 27..31) are still in the ring.
    let (series, ..) = env.list_series(&gpu, jan + 1, &payer).expect("Feb listable");
    assert_eq!(env.account::<Series>(&series).band_grade, BAND_RULE);
    // Dec is SEEDED (index starts after its anchors), always listable on a demo index.
    let (series, ..) = env.list_series(&gpu, jan - 1, &payer).expect("Dec listable");
    assert_eq!(env.account::<Series>(&series).band_grade, BAND_SEEDED);
}

/// A SEEDED older month on a demo index reads its own days, so it is listable only while its
/// first day is still in the ring (Dec 1 2026 + 96 = Mar 7 2027): an overwritten month would
/// otherwise sync every day as forced at x0.
#[test]
fn demo_seeded_listing_needs_its_own_days_in_the_ring() {
    let dec = 2026 * 12 + 11;
    let dec1 = embr_math::days_from_civil(2026, 12, 1).unwrap() as u32;
    let mar7 = embr_math::days_from_civil(2027, 3, 7).unwrap() as u32;
    assert_eq!(mar7, dec1 + RING as u32);

    // next_day = Mar 7: Dec 1 is still in the ring.
    let (mut env, gpu) = demo_env();
    let payer = env.admin.insecure_clone();
    env.post_until(&gpu, demo_clock(), mar7, 4_590_000);
    let (series, ..) = env.list_series(&gpu, dec, &payer).expect("Dec listable while Dec 1 is in the ring");
    assert_eq!(env.account::<Series>(&series).band_grade, BAND_SEEDED);

    // next_day = Mar 8: day Mar 7 overwrote Dec 1's slot, Dec is no longer listable.
    let (mut env, gpu) = demo_env();
    env.post_until(&gpu, demo_clock(), mar7 + 1, 4_590_000);
    let payer = env.admin.insecure_clone();
    assert_eq!(env.gpu_index(&gpu).slot(dec1).day, mar7);
    let e = env.list_series(&gpu, dec, &payer).unwrap_err();
    assert!(e.contains(&format!("Custom({})", code(EmbrError::NotListable))), "{e}");
}

#[test]
fn series_and_faucet_plumbing() {
    let (mut env, gpu) = demo_env();
    let d0 = d0();
    env.post_until(&gpu, demo_clock(), d0 + 3, 4_590_000);

    // ---- faucet ----
    let user = Keypair::new();
    let operator = env.operator.insecure_clone();
    let user_usd = associated_token::get_associated_token_address(&user.pubkey(), &env.usd_mint);
    let ix = faucet_ix(&env, &user.pubkey());
    env.ok(&[ix], &[&operator]);
    assert_eq!(env.balance(&user_usd), DRIP);
    assert_eq!(env.svm.get_account(&user.pubkey()).unwrap().lamports, SOL / 10);
    let ix = faucet_ix(&env, &user.pubkey());
    env.fails(&[ix], &[&operator], code(EmbrError::FaucetCooldown));
    let fu: FaucetUser = env.account(&pda(&[DRIP_SEED, user.pubkey().as_ref()]));
    assert_eq!(fu.total, DRIP);
    env.svm.airdrop(&user.pubkey(), 10 * SOL).unwrap();

    // ---- list_series: demo Dec 2026, SEEDED from the first value (4.59) ----
    let month: u32 = 2026 * 12 + 11;
    let (series, long_mint, short_mint, vault) = env.list_series(&gpu, month, &user).unwrap();
    let s: Series = env.account(&series);
    assert_eq!((s.floor, s.cap, s.x0, s.band_grade), (2_250_000, 9_200_000, 4_590_000, BAND_SEEDED));
    assert_eq!((s.n, s.start_day, s.k), (31, embr_math::days_from_civil(2026, 12, 1).unwrap() as u32, 0));
    assert_eq!(s.start_ts, T0 + (s.start_day - d0) as i64 * DAY);
    assert_eq!(
        s.exec_long_tok_bump,
        Pubkey::find_program_address(&[EXEC_TOK_SEED, long_mint.as_ref()], &embr::id()).1
    );

    // ---- mint_pair / redeem_pair ----
    let user_long = env.put_token_account(long_mint, user.pubkey());
    let user_short = env.put_token_account(short_mint, user.pubkey());
    let pair_ix = |redeem: bool, q: u64| {
        let data = if redeem {
            embr::instruction::RedeemPair { q }.data()
        } else {
            embr::instruction::MintPair { q }.data()
        };
        Instruction::new_with_bytes(
            embr::id(),
            &data,
            embr::accounts::PairAccounts {
                owner: user.pubkey(),
                series,
                long_mint,
                short_mint,
                vault,
                owner_usd: user_usd,
                owner_long: user_long,
                owner_short: user_short,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
        )
    };
    env.fails(&[pair_ix(false, 150)], &[&user], code(EmbrError::NotLot));
    env.ok(&[pair_ix(false, 10 * U)], &[&user]);
    assert_eq!(env.balance(&vault), 92 * U);
    assert_eq!(env.balance(&user_long), 10 * U);
    env.ok(&[pair_ix(true, 5 * U)], &[&user]);
    assert_eq!(env.balance(&vault), 46 * U);
    assert_eq!(env.balance(&user_usd), DRIP - 46 * U);

    // ---- stream_out 1 Long before the month starts: paid_now = F * q / U = 2.25 ----
    let stream_ix = |side: u8, mint: Pubkey, tok: Pubkey, nonce: u64| {
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::StreamOut { side, q: U, payee: user.pubkey(), nonce }.data(),
            embr::accounts::StreamOut {
                owner: user.pubkey(),
                rent_payer: user.pubkey(),
                gpu_index: gpu,
                series,
                side_mint: mint,
                owner_tok: tok,
                position: pda(&[POSITION_SEED, series.as_ref(), user.pubkey().as_ref(), &nonce.to_le_bytes()]),
                vault,
                payee_usd: user_usd,
                token_program: spl_token::ID,
                system_program: anchor_lang::system_program::ID,
            }
            .to_account_metas(None),
        )
    };
    let position = pda(&[POSITION_SEED, series.as_ref(), user.pubkey().as_ref(), &42u64.to_le_bytes()]);
    env.ok(&[stream_ix(SIDE_LONG, long_mint, user_long, 42)], &[&user]);
    let p: Position = env.account(&position);
    assert_eq!((p.q, p.paid, p.side, p.opened_k, p.closed), (U, 2_250_000, SIDE_LONG, 0, false));
    assert_eq!(env.balance(&user_long), 4 * U);

    // A second position (1 Short, paid_now = 0 at k = 0), collected later through claim_many.
    let position2 = pda(&[POSITION_SEED, series.as_ref(), user.pubkey().as_ref(), &43u64.to_le_bytes()]);
    env.ok(&[stream_ix(SIDE_SHORT, short_mint, user_short, 43)], &[&user]);
    assert_eq!(env.account::<Position>(&position2).paid, 0);

    let claim_ix = || {
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::Claim {}.data(),
            embr::accounts::Claim { gpu_index: gpu, series, position, vault, payee_usd: user_usd, token_program: spl_token::ID }
                .to_account_metas(None),
        )
    };
    let before = env.balance(&user_usd);
    env.ok(&[claim_ix()], &[&user]);
    assert_eq!(env.balance(&user_usd), before, "nothing owed before the month starts");

    // ---- run the whole month at a flat 4.59 and sync ----
    let end_day = s.start_day + s.n as u32;
    env.post_until(&gpu, demo_clock(), end_day, 4_590_000);
    let sync_ix = Instruction::new_with_bytes(
        embr::id(),
        &embr::instruction::Sync { max_days: 10 }.data(),
        embr::accounts::SyncSeries { gpu_index: gpu, series }.to_account_metas(None),
    );
    let logs = env.ok(std::slice::from_ref(&sync_ix), &[&user]);
    assert_eq!(events::<embr::events::FixApplied>(&logs).len(), 10);
    assert_eq!(env.account::<Series>(&series).k, 10);
    env.ok(&[sync_ix], &[&user]);
    assert_eq!(env.account::<Series>(&series).k, 20);

    // claim syncs the rest (k = N) and pays the remainder: total owed = 4.59, paid 2.25 already.
    let before = env.balance(&user_usd);
    env.ok(&[claim_ix()], &[&user]);
    let s: Series = env.account(&series);
    assert_eq!((s.k, s.s), (31, 31 * 4_590_000));
    assert_eq!(env.balance(&user_usd) - before, 4_590_000 - 2_250_000);
    let p: Position = env.account(&position);
    assert!(p.closed);
    env.fails(&[claim_ix()], &[&user], code(EmbrError::PositionClosed));

    // claim_many: a bad pair (closed position 1, wrong payee account) is skipped, position 2 pays
    // its final Short value 4.61.
    let mut ix = Instruction::new_with_bytes(
        embr::id(),
        &embr::instruction::ClaimMany {}.data(),
        embr::accounts::ClaimMany { gpu_index: gpu, series, vault, token_program: spl_token::ID }.to_account_metas(None),
    );
    use anchor_lang::solana_program::instruction::AccountMeta;
    ix.accounts.extend([
        AccountMeta::new(position, false),
        AccountMeta::new(user_long, false),
        AccountMeta::new(position2, false),
        AccountMeta::new(user_usd, false),
    ]);
    let before = env.balance(&user_usd);
    env.ok(&[ix], &[&user]);
    assert_eq!(env.balance(&user_usd) - before, 4_610_000);
    let p2: Position = env.account(&position2);
    assert!(p2.closed && p2.paid == 4_610_000);

    // reclaim the position rent
    let ix = Instruction::new_with_bytes(
        embr::id(),
        &embr::instruction::ReclaimPositionRent {}.data(),
        embr::accounts::ReclaimPositionRent { rent_payer: user.pubkey(), position }.to_account_metas(None),
    );
    env.ok(&[ix], &[&user]);
    assert!(!env.exists(&position));

    // ---- settle the remaining 4 Long and 4 Short: Long 4.59, Short 4.61 per token ----
    let settle_ix = |side: u8, q: u64, mint: Pubkey, tok: Pubkey| {
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::Settle { side, q }.data(),
            embr::accounts::Settle {
                owner: user.pubkey(),
                series,
                side_mint: mint,
                owner_tok: tok,
                owner_usd: user_usd,
                vault,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
        )
    };
    let before = env.balance(&user_usd);
    env.ok(&[settle_ix(SIDE_LONG, 4 * U, long_mint, user_long)], &[&user]);
    env.ok(&[settle_ix(SIDE_SHORT, 4 * U, short_mint, user_short)], &[&user]);
    assert_eq!(env.balance(&user_usd) - before, 4 * 4_590_000 + 4 * 4_610_000);
    // Everything paid out: the vault is empty and the ledger mirrors it.
    assert_eq!(env.balance(&vault), 0);
    assert_eq!(env.account::<Series>(&series).ledger, 0);
}

#[test]
fn unstream_intent_escrow_and_agent_lifecycle() {
    let (mut env, gpu) = demo_env();
    let d0 = d0();
    let clock = demo_clock();
    env.post_until(&gpu, clock, d0 + 1, 4_590_000);

    let user = Keypair::new();
    env.svm.airdrop(&user.pubkey(), 10 * SOL).unwrap();
    let operator = env.operator.insecure_clone();
    let user_usd = associated_token::get_associated_token_address(&user.pubkey(), &env.usd_mint);
    let ix = faucet_ix(&env, &user.pubkey());
    env.ok(&[ix], &[&operator]);

    let month: u32 = 2026 * 12 + 11;
    let (series, long_mint, short_mint, vault) = env.list_series(&gpu, month, &user).unwrap();
    let user_long = env.put_token_account(long_mint, user.pubkey());
    let user_short = env.put_token_account(short_mint, user.pubkey());
    let ix = Instruction::new_with_bytes(
        embr::id(),
        &embr::instruction::MintPair { q: 2 * U }.data(),
        embr::accounts::PairAccounts {
            owner: user.pubkey(),
            series,
            long_mint,
            short_mint,
            vault,
            owner_usd: user_usd,
            owner_long: user_long,
            owner_short: user_short,
            token_program: spl_token::ID,
        }
        .to_account_metas(None),
    );
    env.ok(&[ix], &[&user]);

    // stream_out 1 Short (paid_now = 0 at k = 0), then unstream it.
    let nonce = 7u64;
    let position = pda(&[POSITION_SEED, series.as_ref(), user.pubkey().as_ref(), &nonce.to_le_bytes()]);
    let ix = Instruction::new_with_bytes(
        embr::id(),
        &embr::instruction::StreamOut { side: SIDE_SHORT, q: U, payee: user.pubkey(), nonce }.data(),
        embr::accounts::StreamOut {
            owner: user.pubkey(),
            rent_payer: user.pubkey(),
            gpu_index: gpu,
            series,
            side_mint: short_mint,
            owner_tok: user_short,
            position,
            vault,
            payee_usd: user_usd,
            token_program: spl_token::ID,
            system_program: anchor_lang::system_program::ID,
        }
        .to_account_metas(None),
    );
    env.ok(&[ix], &[&user]);
    assert_eq!(env.account::<Series>(&series).short_in_positions, U);
    let ix = Instruction::new_with_bytes(
        embr::id(),
        &embr::instruction::Unstream {}.data(),
        embr::accounts::Unstream {
            owner: user.pubkey(),
            gpu_index: gpu,
            series,
            position,
            rent_payer: user.pubkey(),
            side_mint: short_mint,
            owner_tok: user_short,
            owner_usd: user_usd,
            vault,
            token_program: spl_token::ID,
        }
        .to_account_metas(None),
    );
    env.ok(&[ix], &[&user]);
    assert_eq!(env.balance(&user_short), 2 * U);
    assert_eq!(env.account::<Series>(&series).short_in_positions, 0);
    assert!(!env.exists(&position));

    // ---- create_intent escrows ceil(max_price * q / U) in exec_usd; cancel refunds ----
    let (exec, exec_usd) = (env.exec, env.exec_usd);
    let intent_ix = |nonce: u64, q: u64| {
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::CreateIntent {
                nonce,
                position_nonce: 99,
                side: SIDE_LONG,
                q,
                trigger_kind: TRIGGER_BELOW,
                trigger_value: 4_500_000,
                max_price: 4_700_000,
                daily: true,
                expiry: T0 + 100 * DAY,
            }
            .data(),
            embr::accounts::CreateIntent {
                owner: user.pubkey(),
                rent_payer: user.pubkey(),
                gpu_index: gpu,
                series,
                intent: pda(&[INTENT_SEED, user.pubkey().as_ref(), &nonce.to_le_bytes()]),
                owner_usd: user_usd,
                exec,
                exec_usd,
                token_program: spl_token::ID,
                system_program: anchor_lang::system_program::ID,
            }
            .to_account_metas(None),
        )
    };
    env.fails(&[intent_ix(1, 5_000)], &[&user], code(EmbrError::NotTradeLot));
    let before = env.balance(&user_usd);
    env.ok(&[intent_ix(1, 3 * U)], &[&user]);
    assert_eq!(env.balance(&env.exec_usd), 14_100_000);
    let intent = pda(&[INTENT_SEED, user.pubkey().as_ref(), &1u64.to_le_bytes()]);
    let i: Intent = env.account(&intent);
    assert_eq!((i.escrow, i.created_day, i.daily), (14_100_000, d0 + 1, true));

    // execute_intent runs every check before the Phoenix CPI (still TODO(phoenix)).
    let fake_market = Pubkey::new_unique();
    env.svm
        .set_account(
            fake_market,
            Account { lamports: SOL, data: vec![0; 576], owner: PHOENIX_PROGRAM_ID, executable: false, rent_epoch: 0 },
        )
        .unwrap();
    let exec_ix = |env: &Env| {
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::ExecuteIntent {}.data(),
            embr::accounts::ExecuteIntent {
                executor: operator.pubkey(),
                config: env.config,
                gpu_index: gpu,
                series,
                intent,
                intent_rent_payer: user.pubkey(),
                owner: user.pubkey(),
                side_mint: long_mint,
                owner_tok: user_long,
                owner_usd: user_usd,
                position: pda(&[POSITION_SEED, series.as_ref(), user.pubkey().as_ref(), &99u64.to_le_bytes()]),
                vault,
                exec: env.exec,
                exec_usd: env.exec_usd,
                exec_tok: pda(&[EXEC_TOK_SEED, long_mint.as_ref()]),
                phoenix_program: PHOENIX_PROGRAM_ID,
                phoenix_log_authority: PHOENIX_LOG_AUTHORITY,
                market: fake_market,
                base_vault: Pubkey::new_unique(),
                quote_vault: Pubkey::new_unique(),
                token_program: spl_token::ID,
                system_program: anchor_lang::system_program::ID,
            }
            .to_account_metas(None),
        )
    };
    let ix = exec_ix(&env);
    env.fails(&[ix], &[&operator], code(EmbrError::FixTooOld)); // no fix since the intent was created
    env.post_until(&gpu, clock, d0 + 2, 4_590_000);
    let ix = exec_ix(&env);
    env.fails(&[ix], &[&operator], code(EmbrError::IntentNotTriggered)); // 4.59 is not below 4.50
    env.post_until(&gpu, clock, d0 + 3, 4_400_000);
    let ix = exec_ix(&env);
    env.fails(&[ix], &[&operator], code(EmbrError::BadMarket)); // series markets not set yet

    let ix = Instruction::new_with_bytes(
        embr::id(),
        &embr::instruction::CancelIntent {}.data(),
        embr::accounts::CancelIntent {
            owner: user.pubkey(),
            intent,
            rent_payer: user.pubkey(),
            exec: env.exec,
            exec_usd: env.exec_usd,
            owner_usd: user_usd,
            token_program: spl_token::ID,
        }
        .to_account_metas(None),
    );
    env.ok(&[ix], &[&user]);
    assert_eq!(env.balance(&user_usd), before);
    assert_eq!(env.balance(&env.exec_usd), 0);
    assert!(!env.exists(&intent));

    // ---- agent allowance: create escrows the budget, update adds to it, revoke refunds it ----
    let agent = Keypair::new();
    env.svm.airdrop(&agent.pubkey(), SOL).unwrap();
    let allowance = pda(&[AGENT_SEED, user.pubkey().as_ref(), agent.pubkey().as_ref()]);
    let ix = Instruction::new_with_bytes(
        embr::id(),
        &embr::instruction::CreateAllowance {
            agent: agent.pubkey(),
            budget: 50 * U,
            cap_per_trade: 10 * U,
            trades_per_day: 3,
            end_ts: T0 + 1_000 * DAY,
        }
        .data(),
        embr::accounts::CreateAllowance {
            owner: user.pubkey(),
            rent_payer: user.pubkey(),
            allowance,
            owner_usd: user_usd,
            exec,
            exec_usd,
            token_program: spl_token::ID,
            system_program: anchor_lang::system_program::ID,
        }
        .to_account_metas(None),
    );
    env.ok(&[ix], &[&user]);
    assert_eq!(env.balance(&env.exec_usd), 50 * U);
    let al: AgentAllowance = env.account(&allowance);
    assert_eq!((al.escrow, al.trades_per_day, al.agent), (50 * U, 3, agent.pubkey()));

    let update_ix = |signer: &Pubkey, end_ts: i64, add: u64| {
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::UpdateAllowance { cap_per_trade: 20 * U, trades_per_day: 5, end_ts, add_budget: add }
                .data(),
            embr::accounts::UpdateAllowance {
                owner: *signer,
                allowance,
                owner_usd: user_usd,
                exec,
                exec_usd,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
        )
    };
    // The agent cannot raise its own caps (seeds use the signer as owner).
    let ix = update_ix(&agent.pubkey(), T0 + 2_000 * DAY, 0);
    assert!(env.send(&[ix], &[&agent]).is_err());
    let ix = update_ix(&user.pubkey(), T0, 0);
    env.fails(&[ix], &[&user], code(EmbrError::AllowanceExpired));
    let ix = update_ix(&user.pubkey(), T0 + 2_000 * DAY, 25 * U);
    env.ok(&[ix], &[&user]);
    let al: AgentAllowance = env.account(&allowance);
    assert_eq!(
        (al.budget, al.escrow, al.cap_per_trade, al.trades_per_day, al.end_ts),
        (75 * U, 75 * U, 20 * U, 5, T0 + 2_000 * DAY)
    );
    assert_eq!(env.balance(&env.exec_usd), 75 * U);

    // request_approval by the agent (rent paid by the agent), then close it after expiry.
    let approval = pda(&[APPROVAL_SEED, allowance.as_ref(), &5u64.to_le_bytes()]);
    let expires_ts = env.now() + 50 * DAY;
    let ix = Instruction::new_with_bytes(
        embr::id(),
        &embr::instruction::RequestApproval { nonce: 5, side: SIDE_LONG, q: 4 * U, max_price: 4_700_000, daily: false, expires_ts }
            .data(),
        embr::accounts::RequestApproval {
            agent: agent.pubkey(),
            rent_payer: agent.pubkey(),
            allowance,
            series,
            approval,
            system_program: anchor_lang::system_program::ID,
        }
        .to_account_metas(None),
    );
    env.ok(&[ix], &[&agent]);
    let ap: Approval = env.account(&approval);
    assert_eq!((ap.q, ap.allowance, ap.rent_payer), (4 * U, allowance, agent.pubkey()));

    let stranger = Keypair::new();
    env.svm.airdrop(&stranger.pubkey(), SOL).unwrap();
    let close_ix = Instruction::new_with_bytes(
        embr::id(),
        &embr::instruction::CloseApproval {}.data(),
        embr::accounts::CloseApproval { approval, rent_payer: agent.pubkey() }.to_account_metas(None),
    );
    env.fails(std::slice::from_ref(&close_ix), &[&stranger], code(EmbrError::ApprovalNotExpired));
    env.set_time(expires_ts);
    let agent_before = env.svm.get_account(&agent.pubkey()).unwrap().lamports;
    let logs = env.ok(&[close_ix], &[&stranger]);
    assert_eq!(events::<embr::events::ApprovalClosed>(&logs).len(), 1);
    assert!(!env.exists(&approval));
    assert!(env.svm.get_account(&agent.pubkey()).unwrap().lamports > agent_before, "rent refunded");

    let ix = Instruction::new_with_bytes(
        embr::id(),
        &embr::instruction::RevokeAllowance {}.data(),
        embr::accounts::RevokeAllowance {
            owner: user.pubkey(),
            allowance,
            rent_payer: user.pubkey(),
            exec: env.exec,
            exec_usd: env.exec_usd,
            owner_usd: user_usd,
            token_program: spl_token::ID,
        }
        .to_account_metas(None),
    );
    env.ok(&[ix], &[&user]);
    assert_eq!(env.balance(&env.exec_usd), 0);
    assert_eq!(env.balance(&user_usd), before);
    assert!(!env.exists(&allowance));
}

#[test]
fn calendar_and_constants() {
    // Jan 2027 = month index 24_324.
    assert_eq!(embr_math::month_index(2027, 1).unwrap(), 24_324);
    assert_eq!(embr_math::first_day_of(24_324).unwrap() as i64, embr_math::days_from_civil(2027, 1, 1).unwrap());
    assert_eq!(embr_math::days_in(2028 * 12 + 1), 29);
    // Phoenix log authority constant is the ["log"] PDA of the Phoenix program.
    assert_eq!(Pubkey::find_program_address(&[b"log"], &PHOENIX_PROGRAM_ID).0, PHOENIX_LOG_AUTHORITY);
    // Program constants match embr-math's.
    assert_eq!((U, LOT, TRADE_LOT, TICK, GRID, P_MIN, P_MAX, MAX_Q), (
        embr_math::U,
        embr_math::LOT,
        embr_math::TRADE_LOT,
        embr_math::TICK,
        embr_math::GRID,
        embr_math::P_MIN,
        embr_math::P_MAX,
        embr_math::MAX_Q
    ));
    assert_eq!(MAX_VALUES, embr_math::MAX_VALUES);
}
