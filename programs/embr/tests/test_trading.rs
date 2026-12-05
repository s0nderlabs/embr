//! Trading through Phoenix, end to end in LiteSVM with the REAL Phoenix Legacy binary
//! (tests/fixtures/phoenix.so, fetched by tests/fixtures/fetch-phoenix.sh): execute_intent,
//! agent_trade and approve_trade, each a Phoenix Swap CPI with the Exec PDA as trader.
//!
//! World: tUSD, initialize, a demo-clock H100 index, the Dec 2026 series, both Phoenix markets
//! for it (embr convention, set with set_markets), a maker with an approved seat resting
//!   Long:  bid 10 @ $4.50, asks 10 @ $4.60 and 5 @ $4.70
//!   Short: asks 10 @ $4.50 and 5 @ $4.65
//! Run with `anchor build && cargo test -p embr --test test_trading -- --nocapture`.
mod common;

use {
    anchor_lang::{
        solana_program::{instruction::Instruction, pubkey::Pubkey, system_instruction},
        InstructionData, Space, ToAccountMetas,
    },
    anchor_spl::token::spl_token,
    common::{phoenix::*, *},
    embr::{constants::*, error::EmbrError, events::*, state::*},
    solana_keypair::Keypair,
    solana_signer::Signer,
};

const T0: i64 = 1_800_000_000;
const DAY: i64 = 600; // demo clock: 10-minute index days
const UTC_DAY: i64 = 86_400; // agent trades-per-day window
const GPU_ID: [u8; 8] = *b"dH100\0\0\0";
const MONTH: u32 = 2026 * 12 + 11; // Dec 2026

fn d0() -> u32 {
    embr_math::days_from_civil(2026, 11, 1).unwrap() as u32
}

fn clock() -> IndexClock {
    IndexClock { epoch_ts: T0, epoch_day: d0(), day_secs: DAY as u32 }
}

/// One Phoenix market and its vaults.
#[derive(Clone, Copy)]
struct Mkt {
    market: Pubkey,
    base_vault: Pubkey,
    quote_vault: Pubkey,
}

struct User {
    kp: Keypair,
    usd: Pubkey,
    long: Pubkey,
    short: Pubkey,
}

impl User {
    fn key(&self) -> Pubkey {
        self.kp.pubkey()
    }
    fn tok(&self, side: u8) -> Pubkey {
        if side == SIDE_LONG {
            self.long
        } else {
            self.short
        }
    }
}

struct World {
    env: Env,
    gpu: Pubkey,
    series: Pubkey,
    long_mint: Pubkey,
    short_mint: Pubkey,
    vault: Pubkey,
    long_mkt: Mkt,
    short_mkt: Mkt,
    maker: User,
    cranker: Keypair,
}

fn cu_line(label: &str, cu: u64) {
    println!("CU {label:<44} {cu:>7}");
}

/// Creates and activates a Phoenix market (embr convention) for `base_mint` / tUSD.
fn create_market(env: &mut Env, authority: &Keypair, base_mint: &Pubkey) -> Mkt {
    let market_kp = Keypair::new();
    let market = market_kp.pubkey();
    let rent = env.svm.minimum_balance_for_rent_exemption(MARKET_SPACE);
    let usd = env.usd_mint;
    env.ok(
        &[
            system_instruction::create_account(&authority.pubkey(), &market, rent, MARKET_SPACE as u64, &PHOENIX),
            initialize_market(&market, &authority.pubkey(), base_mint, &usd),
        ],
        &[authority, &market_kp],
    );
    env.ok(&[change_market_status(&authority.pubkey(), &market, 1)], &[authority]);
    Mkt { market, base_vault: vault(&market, base_mint), quote_vault: vault(&market, &usd) }
}

/// Approved seat for `maker` on `m` (authority = market authority).
fn approve_seat(env: &mut Env, authority: &Keypair, m: &Mkt, maker: &Pubkey) {
    env.ok(
        &[
            request_seat_authorized(&authority.pubkey(), &authority.pubkey(), &m.market, maker),
            change_seat_status(&authority.pubkey(), &m.market, maker, 1),
        ],
        &[authority],
    );
}

impl World {
    fn new() -> World {
        let mut env = Env::new(T0);
        env.svm.add_program(PHOENIX, &phoenix_so()).unwrap();
        env.initialize(10_000_000 * U);
        let gpu = env.register_gpu(GPU_ID, true, clock(), 120, d0());
        env.post_until(&gpu, clock(), d0() + 1, 4_590_000); // day d0 = $4.59, next_day = d0 + 1
        let admin = env.admin.insecure_clone();
        let (series, long_mint, short_mint, vault) = env.list_series(&gpu, MONTH, &admin).unwrap();

        let long_mkt = create_market(&mut env, &admin, &long_mint);
        let short_mkt = create_market(&mut env, &admin, &short_mint);
        let ix = Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::SetMarkets {}.data(),
            embr::accounts::SetMarkets {
                admin: admin.pubkey(),
                config: env.config,
                series,
                long_market: long_mkt.market,
                short_market: short_mkt.market,
            }
            .to_account_metas(None),
        );
        env.ok(&[ix], &[&admin]);

        let cranker = Keypair::new();
        env.svm.airdrop(&cranker.pubkey(), 10 * SOL).unwrap();
        let mut w = World {
            env,
            gpu,
            series,
            long_mint,
            short_mint,
            vault,
            long_mkt,
            short_mkt,
            maker: User { kp: Keypair::new(), usd: Pubkey::default(), long: Pubkey::default(), short: Pubkey::default() },
            cranker,
        };
        // Maker: tUSD float, 40 pairs, approved seats, resting book.
        w.maker = w.user(1_000 * U);
        w.maker_mint_pair(40 * U);
        let mk = w.maker.key();
        approve_seat(&mut w.env, &admin, &long_mkt, &mk);
        approve_seat(&mut w.env, &admin, &short_mkt, &mk);
        let usd = w.env.usd_mint;
        let (m_usd, m_long, m_short) = (w.maker.usd, w.maker.long, w.maker.short);
        let maker = w.maker.kp.insecure_clone();
        w.env.ok(
            &[place_multiple_post_only(&long_mkt.market, &mk, &m_long, &m_usd, &long_mint, &usd, &[(450, 1_000)], &[(460, 1_000), (470, 500)])],
            &[&maker],
        );
        w.env.ok(
            &[place_multiple_post_only(&short_mkt.market, &mk, &m_short, &m_usd, &short_mint, &usd, &[], &[(450, 1_000), (465, 500)])],
            &[&maker],
        );
        w
    }

    /// A funded wallet with token accounts for tUSD, Long and Short.
    fn user(&mut self, usd_amount: u64) -> User {
        let kp = Keypair::new();
        self.env.svm.airdrop(&kp.pubkey(), 10 * SOL).unwrap();
        let usd = self.env.put_token_account(self.env.usd_mint, kp.pubkey());
        let long = self.env.put_token_account(self.long_mint, kp.pubkey());
        let short = self.env.put_token_account(self.short_mint, kp.pubkey());
        self.env.mint_float(&usd, usd_amount);
        User { kp, usd, long, short }
    }

    /// mint_pair for the maker at the series cap.
    fn maker_mint_pair(&mut self, q: u64) {
        let m = &self.maker;
        let ix = Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::MintPair { q }.data(),
            embr::accounts::PairAccounts {
                owner: m.key(),
                series: self.series,
                long_mint: self.long_mint,
                short_mint: self.short_mint,
                vault: self.vault,
                owner_usd: m.usd,
                owner_long: m.long,
                owner_short: m.short,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
        );
        let kp = m.kp.insecure_clone();
        self.env.ok(&[ix], &[&kp]);
    }

    fn mint(&self, side: u8) -> Pubkey {
        if side == SIDE_LONG {
            self.long_mint
        } else {
            self.short_mint
        }
    }

    fn mkt(&self, side: u8) -> Mkt {
        if side == SIDE_LONG {
            self.long_mkt
        } else {
            self.short_mkt
        }
    }

    fn position(&self, owner: &Pubkey, nonce: u64) -> Pubkey {
        pda(&[POSITION_SEED, self.series.as_ref(), owner.as_ref(), &nonce.to_le_bytes()])
    }

    /// Posts `value` for every index day up to (excluding) `until`.
    fn post_until(&mut self, until: u32, value: u32) {
        let gpu = self.gpu;
        self.env.post_until(&gpu, clock(), until, value);
    }

    fn next_day(&self) -> u32 {
        self.env.gpu_index(&self.gpu).next_day
    }

    // ---------------- intents ----------------

    #[allow(clippy::too_many_arguments)]
    fn create_intent_ix(&self, u: &User, nonce: u64, side: u8, q: u64, kind: u8, trigger: u32, max_price: u32, daily: bool, expiry: i64) -> Instruction {
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::CreateIntent {
                nonce,
                position_nonce: 1_000 + nonce,
                side,
                q,
                trigger_kind: kind,
                trigger_value: trigger,
                max_price,
                daily,
                expiry,
            }
            .data(),
            embr::accounts::CreateIntent {
                owner: u.key(),
                rent_payer: u.key(),
                gpu_index: self.gpu,
                series: self.series,
                intent: intent_pda(&u.key(), nonce),
                owner_usd: u.usd,
                exec: self.env.exec,
                exec_usd: self.env.exec_usd,
                token_program: spl_token::ID,
                system_program: anchor_lang::system_program::ID,
            }
            .to_account_metas(None),
        )
    }

    #[allow(clippy::too_many_arguments)]
    fn create_intent(&mut self, u: &User, nonce: u64, side: u8, q: u64, kind: u8, trigger: u32, max_price: u32, daily: bool, expiry: i64) -> Pubkey {
        let ix = self.create_intent_ix(u, nonce, side, q, kind, trigger, max_price, daily, expiry);
        self.env.ok(&[ix], &[&u.kp]);
        intent_pda(&u.key(), nonce)
    }

    /// execute_intent by the cranker against market `m` (normally the series market).
    fn exec_intent_ix(&self, u: &User, intent: &Pubkey, m: Mkt) -> Instruction {
        let i: Intent = self.env.account(intent);
        let side_mint = self.mint(i.side);
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::ExecuteIntent {}.data(),
            embr::accounts::ExecuteIntent {
                executor: self.cranker.pubkey(),
                config: self.env.config,
                gpu_index: self.gpu,
                series: self.series,
                intent: *intent,
                intent_rent_payer: i.rent_payer,
                owner: u.key(),
                side_mint,
                owner_tok: u.tok(i.side),
                owner_usd: u.usd,
                position: self.position(&u.key(), i.position_nonce),
                vault: self.vault,
                exec: self.env.exec,
                exec_usd: self.env.exec_usd,
                exec_tok: pda(&[EXEC_TOK_SEED, side_mint.as_ref()]),
                phoenix_program: PHOENIX,
                phoenix_log_authority: PHOENIX_LOG_AUTHORITY,
                market: m.market,
                base_vault: m.base_vault,
                quote_vault: m.quote_vault,
                token_program: spl_token::ID,
                system_program: anchor_lang::system_program::ID,
            }
            .to_account_metas(None),
        )
    }

    fn execute(&mut self, u: &User, intent: &Pubkey) -> Result<(Vec<String>, u64), String> {
        let i: Intent = self.env.account(intent);
        let ix = self.exec_intent_ix(u, intent, self.mkt(i.side));
        let cranker = self.cranker.insecure_clone();
        self.env.send_cu(&[ix], &[&cranker])
    }

    // ---------------- agents ----------------

    fn allowance(&self, owner: &Pubkey, agent: &Pubkey) -> Pubkey {
        pda(&[AGENT_SEED, owner.as_ref(), agent.as_ref()])
    }

    fn create_allowance(&mut self, owner: &User, agent: &Pubkey, budget: u64, cap: u64, per_day: u8, end_ts: i64) -> Pubkey {
        let allowance = self.allowance(&owner.key(), agent);
        let ix = Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::CreateAllowance { agent: *agent, budget, cap_per_trade: cap, trades_per_day: per_day, end_ts }.data(),
            embr::accounts::CreateAllowance {
                owner: owner.key(),
                rent_payer: owner.key(),
                allowance,
                owner_usd: owner.usd,
                exec: self.env.exec,
                exec_usd: self.env.exec_usd,
                token_program: spl_token::ID,
                system_program: anchor_lang::system_program::ID,
            }
            .to_account_metas(None),
        );
        self.env.ok(&[ix], &[&owner.kp]);
        allowance
    }

    /// agent_trade signed by `agent` (also the rent payer) for `owner`, against market `m`.
    #[allow(clippy::too_many_arguments)]
    fn agent_trade_ix(&self, agent: &Pubkey, owner: &User, side: u8, q: u64, max_price: u32, daily: bool, nonce: u64, m: Mkt) -> Instruction {
        let side_mint = self.mint(side);
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::AgentTrade { side, q, max_price, daily, nonce }.data(),
            embr::accounts::AgentTradeAccounts {
                agent: *agent,
                rent_payer: *agent,
                allowance: self.allowance(&owner.key(), agent),
                owner: owner.key(),
                config: self.env.config,
                gpu_index: self.gpu,
                series: self.series,
                side_mint,
                owner_tok: owner.tok(side),
                owner_usd: owner.usd,
                position: self.position(&owner.key(), nonce),
                vault: self.vault,
                exec: self.env.exec,
                exec_usd: self.env.exec_usd,
                exec_tok: pda(&[EXEC_TOK_SEED, side_mint.as_ref()]),
                phoenix_program: PHOENIX,
                phoenix_log_authority: PHOENIX_LOG_AUTHORITY,
                market: m.market,
                base_vault: m.base_vault,
                quote_vault: m.quote_vault,
                token_program: spl_token::ID,
                system_program: anchor_lang::system_program::ID,
            }
            .to_account_metas(None),
        )
    }

    #[allow(clippy::too_many_arguments)]
    fn agent_trade(&mut self, agent: &Keypair, owner: &User, side: u8, q: u64, max_price: u32, daily: bool, nonce: u64) -> Result<(Vec<String>, u64), String> {
        let ix = self.agent_trade_ix(&agent.pubkey(), owner, side, q, max_price, daily, nonce, self.mkt(side));
        self.env.send_cu(&[ix], &[agent])
    }

    #[allow(clippy::too_many_arguments)]
    fn request_approval(&mut self, agent: &Keypair, owner: &User, nonce: u64, side: u8, q: u64, max_price: u32, daily: bool, expires_ts: i64) -> Pubkey {
        let ix = self.request_approval_ix(agent, owner, nonce, side, q, max_price, daily, expires_ts);
        self.env.ok(&[ix], &[agent]);
        let allowance = self.allowance(&owner.key(), &agent.pubkey());
        pda(&[APPROVAL_SEED, allowance.as_ref(), &nonce.to_le_bytes()])
    }

    #[allow(clippy::too_many_arguments)]
    fn request_approval_ix(&self, agent: &Keypair, owner: &User, nonce: u64, side: u8, q: u64, max_price: u32, daily: bool, expires_ts: i64) -> Instruction {
        let allowance = self.allowance(&owner.key(), &agent.pubkey());
        let approval = pda(&[APPROVAL_SEED, allowance.as_ref(), &nonce.to_le_bytes()]);
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::RequestApproval { nonce, side, q, max_price, daily, expires_ts }.data(),
            embr::accounts::RequestApproval {
                agent: agent.pubkey(),
                rent_payer: agent.pubkey(),
                allowance,
                series: self.series,
                approval,
                system_program: anchor_lang::system_program::ID,
            }
            .to_account_metas(None),
        )
    }

    /// approve_trade signed by `signer` acting as the owner of `owner`'s accounts.
    fn approve_ix(&self, signer: &Pubkey, owner: &User, agent: &Pubkey, approval: &Pubkey, m: Option<Mkt>) -> Instruction {
        let ap: Approval = self.env.account(approval);
        let side_mint = self.mint(ap.side);
        let m = m.unwrap_or(self.mkt(ap.side));
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::ApproveTrade {}.data(),
            embr::accounts::ApproveTrade {
                owner: *signer,
                rent_payer: *signer,
                allowance: self.allowance(&owner.key(), agent),
                approval: *approval,
                approval_rent_payer: ap.rent_payer,
                config: self.env.config,
                gpu_index: self.gpu,
                series: self.series,
                side_mint,
                owner_tok: owner.tok(ap.side),
                owner_usd: owner.usd,
                position: self.position(&owner.key(), ap.nonce),
                vault: self.vault,
                exec: self.env.exec,
                exec_usd: self.env.exec_usd,
                exec_tok: pda(&[EXEC_TOK_SEED, side_mint.as_ref()]),
                phoenix_program: PHOENIX,
                phoenix_log_authority: PHOENIX_LOG_AUTHORITY,
                market: m.market,
                base_vault: m.base_vault,
                quote_vault: m.quote_vault,
                token_program: spl_token::ID,
                system_program: anchor_lang::system_program::ID,
            }
            .to_account_metas(None),
        )
    }

    fn revoke(&mut self, owner: &User, agent: &Pubkey) {
        let allowance = self.allowance(&owner.key(), agent);
        let ix = Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::RevokeAllowance {}.data(),
            embr::accounts::RevokeAllowance {
                owner: owner.key(),
                allowance,
                rent_payer: owner.key(),
                exec: self.env.exec,
                exec_usd: self.env.exec_usd,
                owner_usd: owner.usd,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
        );
        self.env.ok(&[ix], &[&owner.kp]);
    }
}

fn intent_pda(owner: &Pubkey, nonce: u64) -> Pubkey {
    pda(&[INTENT_SEED, owner.as_ref(), &nonce.to_le_bytes()])
}

/// The transaction failed inside Phoenix because the full-fill IOC could not fill
/// (`Custom(15)` = NewOrderError, "IOC order failed to meet minimum fill requirements").
fn assert_phoenix_no_fill(r: Result<(Vec<String>, u64), String>) {
    let e = r.expect_err("expected the Phoenix full-fill IOC to fail");
    assert!(e.contains("Custom(15)") && e.contains("minimum fill"), "expected Phoenix min-fill failure, got {e}");
}

fn assert_code(r: Result<(Vec<String>, u64), String>, c: EmbrError) {
    let e = r.err().unwrap_or_else(|| panic!("expected {c:?}, tx succeeded"));
    assert!(e.contains(&format!("Custom({})", code(c))), "expected {c:?} ({}), got {e}", code(c));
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
    let (logs, cu) = w.execute(&u, &intent).expect("execute_intent");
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
    let (logs, cu) = w.execute(&u, &intent).expect("execute_intent daily");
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
    let (logs, cu) = w.execute(&u, &two).expect("two-level fill");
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

    let expire_ix = |w: &World, intent: Pubkey| {
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::ExpireIntent {}.data(),
            embr::accounts::ExpireIntent {
                intent,
                rent_payer: u.key(),
                exec: w.env.exec,
                exec_usd: w.env.exec_usd,
                owner_usd: u.usd,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
        )
    };
    let ix = expire_ix(&w, a);
    w.env.fails(&[ix], &[&stranger], code(EmbrError::IntentNotExpired));

    // Fixes keep coming, but the intent ran out of time.
    let nd = w.next_day();
    w.post_until(nd + 4, 4_590_000);
    assert!(w.env.now() >= now + 3 * DAY);
    assert_code(w.execute(&u, &a), EmbrError::IntentExpired);
    let ix = expire_ix(&w, a);
    w.env.ok(&[ix], &[&stranger]);
    assert!(!w.env.exists(&a));
    assert_eq!(w.env.balance(&u.usd), 100 * U - 9_300_000);

    let ix = Instruction::new_with_bytes(
        embr::id(),
        &embr::instruction::CancelIntent {}.data(),
        embr::accounts::CancelIntent {
            owner: u.key(),
            intent: b,
            rent_payer: u.key(),
            exec: w.env.exec,
            exec_usd: w.env.exec_usd,
            owner_usd: u.usd,
            token_program: spl_token::ID,
        }
        .to_account_metas(None),
    );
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
    let ix = w.approve_ix(&u.key(), &u, &agent.pubkey(), &approval, Some(fake));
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
    let (logs, cu) = w.agent_trade(&agent, &owner, SIDE_LONG, 4 * U, 4_650_000, false, 1).expect("agent trade 1");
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
    let (logs, cu) = w.agent_trade(&agent, &owner, SIDE_SHORT, 2 * U, 4_550_000, true, n3).expect("agent trade daily");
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
    let ix = w.approve_ix(&agent.pubkey(), &owner, &agent.pubkey(), &approval, None);
    assert!(w.env.send(&[ix], &[&agent]).is_err());

    let agent_before = w.env.svm.get_account(&agent.pubkey()).unwrap().lamports;
    let ix = w.approve_ix(&owner.key(), &owner, &agent.pubkey(), &approval, None);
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
        let mut ix = w.approve_ix(&owner.key(), &owner, &agent.pubkey(), &pda(&[APPROVAL_SEED, allowance.as_ref(), &9u64.to_le_bytes()]), None);
        ix.accounts[3].pubkey = approval; // the executed (closed) approval
        ix
    };
    assert!(w.env.send(&[ix], &[&owner.kp]).is_err());

    // Daily approval: 2 Short -> Position (approval-space nonce) for the owner, rent from the
    // owner's payer.
    let n3 = APPROVAL_NONCES | 3;
    let a3 = w.request_approval(&agent, &owner, n3, SIDE_SHORT, 2 * U, 4_550_000, true, now + 1_000);
    let ix = w.approve_ix(&owner.key(), &owner, &agent.pubkey(), &a3, None);
    let (logs, cu) = w.env.send_cu(&[ix], &[&owner.kp]).expect("approve daily");
    cu_line("approve_trade (daily Position)", cu);
    let p: Position = w.env.account(&w.position(&owner.key(), n3));
    assert_eq!((p.owner, p.rent_payer, p.q, p.side), (owner.key(), owner.key(), 2 * U, SIDE_SHORT));
    assert_eq!(events::<ApprovalExecuted>(&logs)[0].position, w.position(&owner.key(), n3));

    // Expired approval: refused, then closable by anyone.
    let a4 = w.request_approval(&agent, &owner, 4, SIDE_LONG, U, 4_650_000, false, now + 1_000);
    w.env.set_time(now + 1_000);
    let ix = w.approve_ix(&owner.key(), &owner, &agent.pubkey(), &a4, None);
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
// Month end and nonce spaces
// ---------------------------------------------------------------------------------------------

/// Once every day of the month has a fix, the month is final even while the stored series
/// still says k < N (nobody synced it). Every path syncs before it checks: a non-daily intent,
/// a non-daily agent_trade, an approval and create_intent are all refused with MonthFinal,
/// nothing is bought on the stale book, and the escrows stay whole.
#[test]
fn final_month_refuses_every_trade_path_after_sync() {
    let mut w = World::new();
    let u = w.user(200 * U);
    let agent = Keypair::new();
    w.env.svm.airdrop(&agent.pubkey(), SOL).unwrap();
    let far = T0 + 10_000 * DAY;
    // Before the month ends: a non-daily intent that is always triggered, an allowance and a
    // pending (non-daily) approval.
    let intent = w.create_intent(&u, 1, SIDE_LONG, 4 * U, TRIGGER_ABOVE, 100_000, 4_700_000, false, far);
    w.create_allowance(&u, &agent.pubkey(), 50 * U, 20 * U, 5, far);
    let approval = w.request_approval(&agent, &u, 1, SIDE_LONG, U, 4_700_000, false, far);
    let escrow = w.env.balance(&w.env.exec_usd);

    // Fixes for every day through Dec 31; the series account itself is not synced.
    let jan1 = embr_math::days_from_civil(2027, 1, 1).unwrap() as u32;
    w.post_until(jan1, 4_590_000);
    let s: Series = w.env.account(&w.series);
    assert!(!s.is_final(), "stored series still unsynced (k = {})", s.k);

    assert_code(w.execute(&u, &intent), EmbrError::MonthFinal);
    assert_code(w.agent_trade(&agent, &u, SIDE_LONG, U, 4_700_000, false, 2), EmbrError::MonthFinal);
    let ix = w.approve_ix(&u.key(), &u, &agent.pubkey(), &approval, None);
    assert_code(w.env.send_cu(&[ix], &[&u.kp]), EmbrError::MonthFinal);
    let ix = w.create_intent_ix(&u, 2, SIDE_LONG, U, TRIGGER_ABOVE, 100_000, 4_700_000, false, far);
    assert_code(w.env.send_cu(&[ix], &[&u.kp]), EmbrError::MonthFinal);

    assert_eq!(w.env.balance(&u.long), 0, "nothing bought after the month ended");
    assert_eq!(w.env.balance(&w.env.exec_usd), escrow, "escrows untouched");
    assert!(w.env.exists(&intent) && w.env.exists(&approval));
}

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
