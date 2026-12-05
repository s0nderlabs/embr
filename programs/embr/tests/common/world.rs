//! A ready trading world shared by tests/test_trading.rs and tests/test_failures.rs: tUSD, a
//! demo-clock H100 index (600 s days), the Dec 2026 series with both Phoenix markets set, and a
//! maker resting a book:
//!   Long:  bid 10 @ $4.50, asks 10 @ $4.60 and 5 @ $4.70
//!   Short: asks 10 @ $4.50 and 5 @ $4.65
//! plus one instruction builder per program instruction the stories need. Needs the real
//! Phoenix binary in tests/fixtures/phoenix.so (tests/fixtures/fetch-phoenix.sh).
#![allow(dead_code, clippy::too_many_arguments)]

use {
    super::{phoenix::*, *},
    anchor_lang::{
        solana_program::{
            instruction::{AccountMeta, Instruction},
            pubkey::Pubkey,
            system_instruction,
        },
        InstructionData, ToAccountMetas,
    },
    anchor_spl::{associated_token, token::spl_token},
    embr::{constants::*, state::*},
    solana_keypair::Keypair,
    solana_signer::Signer,
};

pub const T0: i64 = 1_800_000_000;
/// Demo clock: 10-minute index days.
pub const DAY: i64 = 600;
/// Agent trades-per-day window (UTC days, not index days).
pub const UTC_DAY: i64 = 86_400;
pub const GPU_ID: [u8; 8] = *b"dH100\0\0\0";
/// Dec 2026.
pub const MONTH: u32 = 2026 * 12 + 11;

/// Nov 1 2026: the demo index's first day.
pub fn d0() -> u32 {
    embr_math::days_from_civil(2026, 11, 1).unwrap() as u32
}

/// Day id of a 2026/2027 civil date.
pub fn day_of(y: i64, m: u32, d: u32) -> u32 {
    embr_math::days_from_civil(y, m, d).unwrap() as u32
}

pub fn demo_clock() -> IndexClock {
    IndexClock { epoch_ts: T0, epoch_day: d0(), day_secs: DAY as u32 }
}

/// One Phoenix market and its vaults.
#[derive(Clone, Copy)]
pub struct Mkt {
    pub market: Pubkey,
    pub base_vault: Pubkey,
    pub quote_vault: Pubkey,
}

/// A wallet with token accounts for tUSD, Long and Short.
pub struct User {
    pub kp: Keypair,
    pub usd: Pubkey,
    pub long: Pubkey,
    pub short: Pubkey,
}

impl User {
    pub fn key(&self) -> Pubkey {
        self.kp.pubkey()
    }
    pub fn tok(&self, side: u8) -> Pubkey {
        if side == SIDE_LONG {
            self.long
        } else {
            self.short
        }
    }
}

pub struct World {
    pub env: Env,
    pub gpu: Pubkey,
    pub series: Pubkey,
    pub long_mint: Pubkey,
    pub short_mint: Pubkey,
    pub vault: Pubkey,
    pub long_mkt: Mkt,
    pub short_mkt: Mkt,
    pub maker: User,
    pub cranker: Keypair,
}

/// Creates and activates a Phoenix market (embr convention) for `base_mint` / tUSD.
pub fn create_market(env: &mut Env, authority: &Keypair, base_mint: &Pubkey) -> Mkt {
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
pub fn approve_seat(env: &mut Env, authority: &Keypair, m: &Mkt, maker: &Pubkey) {
    env.ok(
        &[
            request_seat_authorized(&authority.pubkey(), &authority.pubkey(), &m.market, maker),
            change_seat_status(&authority.pubkey(), &m.market, maker, 1),
        ],
        &[authority],
    );
}

pub fn intent_pda(owner: &Pubkey, nonce: u64) -> Pubkey {
    pda(&[INTENT_SEED, owner.as_ref(), &nonce.to_le_bytes()])
}

/// A fresh keypair with `sol` SOL in LiteSVM.
pub fn funded(env: &mut Env, sol: u64) -> Keypair {
    let k = Keypair::new();
    env.svm.airdrop(&k.pubkey(), sol * SOL).unwrap();
    k
}

/// `Err` contains the Anchor code `c`.
pub fn assert_code<T>(r: Result<T, String>, c: embr::error::EmbrError) {
    let e = r.err().unwrap_or_else(|| panic!("expected {c:?}, tx succeeded"));
    assert!(e.contains(&format!("Custom({})", code(c))), "expected {c:?} ({}), got {e}", code(c));
}

/// `Err` contains the raw custom code `c` (Anchor framework codes such as 3012).
pub fn assert_raw_code<T>(r: Result<T, String>, c: u32) {
    let e = r.err().unwrap_or_else(|| panic!("expected Custom({c}), tx succeeded"));
    assert!(e.contains(&format!("Custom({c})")), "expected Custom({c}), got {e}");
}

/// Anchor's AccountNotInitialized: the account was closed (or never existed).
pub const ACCOUNT_NOT_INITIALIZED: u32 = 3012;

// ---------------------------------------------------------------------------------------------
// Builders that need only Env
// ---------------------------------------------------------------------------------------------

pub fn faucet_ix(env: &Env, operator: &Pubkey, user: &Pubkey) -> Instruction {
    Instruction::new_with_bytes(
        embr::id(),
        &embr::instruction::Faucet {}.data(),
        embr::accounts::Faucet {
            operator: *operator,
            rent_payer: *operator,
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

pub fn carry_ix(gpu: &Pubkey, caller: &Pubkey, day: u32) -> Instruction {
    Instruction::new_with_bytes(
        embr::id(),
        &embr::instruction::CarryFix { day }.data(),
        embr::accounts::CarryFix { caller: *caller, gpu_index: *gpu }.to_account_metas(None),
    )
}

pub fn set_posters_ix(env: &Env, signer: &Pubkey, gpu: &Pubkey, posters: [Pubkey; 2]) -> Instruction {
    Instruction::new_with_bytes(
        embr::id(),
        &embr::instruction::SetPosters { posters }.data(),
        embr::accounts::SetPosters { admin: *signer, config: env.config, gpu_index: *gpu }.to_account_metas(None),
    )
}

pub fn set_faucet_params_ix(env: &Env, signer: &Pubkey, cap: u64) -> Instruction {
    Instruction::new_with_bytes(
        embr::id(),
        &embr::instruction::SetFaucetParams {
            drip_amount: 1_000 * U,
            drip_lamports: SOL / 10,
            drip_period_secs: 86_400,
            faucet_cap_total: cap,
        }
        .data(),
        embr::accounts::SetFaucetParams { admin: *signer, config: env.config }.to_account_metas(None),
    )
}

pub fn register_gpu_ix(env: &Env, signer: &Pubkey, gpu_id: [u8; 8], clock: IndexClock, first_day: u32) -> Instruction {
    Instruction::new_with_bytes(
        embr::id(),
        &embr::instruction::RegisterGpu {
            gpu_id,
            label: [0; 16],
            demo: true,
            day_secs: clock.day_secs,
            epoch_ts: clock.epoch_ts,
            epoch_day: clock.epoch_day,
            grace_secs: 120,
            method_hash: [9; 32],
            first_day,
            posters: [*signer, Pubkey::default()],
        }
        .data(),
        embr::accounts::RegisterGpu {
            admin: *signer,
            rent_payer: *signer,
            config: env.config,
            gpu_index: pda(&[GPU_SEED, &gpu_id]),
            system_program: anchor_lang::system_program::ID,
        }
        .to_account_metas(None),
    )
}

pub fn mint_float_ix(env: &Env, signer: &Pubkey, to: &Pubkey, amount: u64) -> Instruction {
    Instruction::new_with_bytes(
        embr::id(),
        &embr::instruction::MintFloat { amount }.data(),
        embr::accounts::MintFloat {
            admin: *signer,
            config: env.config,
            usd_mint: env.usd_mint,
            to: *to,
            token_program: spl_token::ID,
        }
        .to_account_metas(None),
    )
}

impl World {
    pub fn new() -> World {
        let mut env = Env::new(T0);
        env.svm.add_program(PHOENIX, &phoenix_so()).unwrap();
        env.initialize(10_000_000 * U);
        let gpu = env.register_gpu(GPU_ID, true, demo_clock(), 120, d0());
        env.post_until(&gpu, demo_clock(), d0() + 1, 4_590_000); // day d0 = $4.59
        let admin = env.admin.insecure_clone();
        let (series, long_mint, short_mint, vault) = env.list_series(&gpu, MONTH, &admin).unwrap();

        let long_mkt = create_market(&mut env, &admin, &long_mint);
        let short_mkt = create_market(&mut env, &admin, &short_mint);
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
            cranker: Keypair::new(),
        };
        let ix = w.set_markets_ix(&admin.pubkey(), long_mkt.market, short_mkt.market);
        w.env.ok(&[ix], &[&admin]);
        w.env.svm.airdrop(&w.cranker.pubkey(), 10 * SOL).unwrap();

        // Maker: tUSD float, 40 pairs, approved seats, resting book.
        w.maker = w.user(1_000 * U);
        let maker = w.maker.kp.insecure_clone();
        let ix = w.pair_ix(&w.maker, false, 40 * U);
        w.env.ok(&[ix], &[&maker]);
        let mk = w.maker.key();
        approve_seat(&mut w.env, &admin, &long_mkt, &mk);
        approve_seat(&mut w.env, &admin, &short_mkt, &mk);
        let usd = w.env.usd_mint;
        let (m_usd, m_long, m_short) = (w.maker.usd, w.maker.long, w.maker.short);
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

    /// A funded wallet (10 SOL, `usd_amount` tUSD) with token accounts for tUSD, Long, Short.
    pub fn user(&mut self, usd_amount: u64) -> User {
        let kp = funded(&mut self.env, 10);
        let usd = self.env.put_token_account(self.env.usd_mint, kp.pubkey());
        let long = self.env.put_token_account(self.long_mint, kp.pubkey());
        let short = self.env.put_token_account(self.short_mint, kp.pubkey());
        if usd_amount > 0 {
            self.env.mint_float(&usd, usd_amount);
        }
        User { kp, usd, long, short }
    }

    pub fn mint(&self, side: u8) -> Pubkey {
        if side == SIDE_LONG {
            self.long_mint
        } else {
            self.short_mint
        }
    }

    pub fn mkt(&self, side: u8) -> Mkt {
        if side == SIDE_LONG {
            self.long_mkt
        } else {
            self.short_mkt
        }
    }

    pub fn position(&self, owner: &Pubkey, nonce: u64) -> Pubkey {
        pda(&[POSITION_SEED, self.series.as_ref(), owner.as_ref(), &nonce.to_le_bytes()])
    }

    pub fn allowance(&self, owner: &Pubkey, agent: &Pubkey) -> Pubkey {
        pda(&[AGENT_SEED, owner.as_ref(), agent.as_ref()])
    }

    /// Posts `value` for every index day up to (excluding) `until`.
    pub fn post_until(&mut self, until: u32, value: u32) {
        let gpu = self.gpu;
        self.env.post_until(&gpu, demo_clock(), until, value);
    }

    pub fn next_day(&self) -> u32 {
        self.env.gpu_index(&self.gpu).next_day
    }

    pub fn series_state(&self) -> Series {
        self.env.account(&self.series)
    }

    // ---------------- admin ----------------

    pub fn set_markets_ix(&self, signer: &Pubkey, long_market: Pubkey, short_market: Pubkey) -> Instruction {
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::SetMarkets {}.data(),
            embr::accounts::SetMarkets { admin: *signer, config: self.env.config, series: self.series, long_market, short_market }
                .to_account_metas(None),
        )
    }

    // ---------------- series ----------------

    pub fn pair_ix(&self, u: &User, redeem: bool, q: u64) -> Instruction {
        let data = if redeem { embr::instruction::RedeemPair { q }.data() } else { embr::instruction::MintPair { q }.data() };
        Instruction::new_with_bytes(
            embr::id(),
            &data,
            embr::accounts::PairAccounts {
                owner: u.key(),
                series: self.series,
                long_mint: self.long_mint,
                short_mint: self.short_mint,
                vault: self.vault,
                owner_usd: u.usd,
                owner_long: u.long,
                owner_short: u.short,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
        )
    }

    pub fn mint_pair(&mut self, u: &User, q: u64) {
        let ix = self.pair_ix(u, false, q);
        self.env.ok(&[ix], &[&u.kp]);
    }

    /// stream_out with the owner as payee and rent payer.
    pub fn stream_ix(&self, u: &User, side: u8, q: u64, nonce: u64) -> Instruction {
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::StreamOut { side, q, payee: u.key(), nonce }.data(),
            embr::accounts::StreamOut {
                owner: u.key(),
                rent_payer: u.key(),
                gpu_index: self.gpu,
                series: self.series,
                side_mint: self.mint(side),
                owner_tok: u.tok(side),
                position: self.position(&u.key(), nonce),
                vault: self.vault,
                payee_usd: u.usd,
                token_program: spl_token::ID,
                system_program: anchor_lang::system_program::ID,
            }
            .to_account_metas(None),
        )
    }

    pub fn stream_out(&mut self, u: &User, side: u8, q: u64, nonce: u64) -> Pubkey {
        let ix = self.stream_ix(u, side, q, nonce);
        self.env.ok(&[ix], &[&u.kp]);
        self.position(&u.key(), nonce)
    }

    pub fn claim_ix(&self, position: &Pubkey, payee_usd: &Pubkey) -> Instruction {
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::Claim {}.data(),
            embr::accounts::Claim {
                gpu_index: self.gpu,
                series: self.series,
                position: *position,
                vault: self.vault,
                payee_usd: *payee_usd,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
        )
    }

    /// claim_many over (position, payee tUSD account) pairs, all writable.
    pub fn claim_many_ix(&self, pairs: &[(Pubkey, Pubkey)]) -> Instruction {
        let mut ix = Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::ClaimMany {}.data(),
            embr::accounts::ClaimMany { gpu_index: self.gpu, series: self.series, vault: self.vault, token_program: spl_token::ID }
                .to_account_metas(None),
        );
        for (p, payee) in pairs {
            ix.accounts.push(AccountMeta::new(*p, false));
            ix.accounts.push(AccountMeta::new(*payee, false));
        }
        ix
    }

    pub fn settle_ix(&self, u: &User, side: u8, q: u64) -> Instruction {
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::Settle { side, q }.data(),
            embr::accounts::Settle {
                owner: u.key(),
                series: self.series,
                side_mint: self.mint(side),
                owner_tok: u.tok(side),
                owner_usd: u.usd,
                vault: self.vault,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
        )
    }

    pub fn sync_ix(&self, max_days: u8) -> Instruction {
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::Sync { max_days }.data(),
            embr::accounts::SyncSeries { gpu_index: self.gpu, series: self.series }.to_account_metas(None),
        )
    }

    // ---------------- intents ----------------

    /// create_intent with position_nonce = 1_000 + nonce.
    pub fn create_intent_ix(&self, u: &User, nonce: u64, side: u8, q: u64, kind: u8, trigger: u32, max_price: u32, daily: bool, expiry: i64) -> Instruction {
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

    pub fn create_intent(&mut self, u: &User, nonce: u64, side: u8, q: u64, kind: u8, trigger: u32, max_price: u32, daily: bool, expiry: i64) -> Pubkey {
        let ix = self.create_intent_ix(u, nonce, side, q, kind, trigger, max_price, daily, expiry);
        self.env.ok(&[ix], &[&u.kp]);
        intent_pda(&u.key(), nonce)
    }

    /// execute_intent by the cranker against market `m`.
    pub fn exec_intent_ix(&self, u: &User, intent: &Pubkey, m: Mkt) -> Instruction {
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

    pub fn execute(&mut self, u: &User, intent: &Pubkey) -> Result<Vec<String>, String> {
        self.execute_cu(u, intent).map(|(logs, _)| logs)
    }

    /// execute_intent on the series market, also returning the compute units used.
    pub fn execute_cu(&mut self, u: &User, intent: &Pubkey) -> Result<(Vec<String>, u64), String> {
        let i: Intent = self.env.account(intent);
        let ix = self.exec_intent_ix(u, intent, self.mkt(i.side));
        let cranker = self.cranker.insecure_clone();
        self.env.send_cu(&[ix], &[&cranker])
    }

    pub fn expire_intent_ix(&self, u: &User, intent: &Pubkey) -> Instruction {
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::ExpireIntent {}.data(),
            embr::accounts::ExpireIntent {
                intent: *intent,
                rent_payer: u.key(),
                exec: self.env.exec,
                exec_usd: self.env.exec_usd,
                owner_usd: u.usd,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
        )
    }

    /// cancel_intent signed by `signer` (refund to `signer_usd`); only the owner may.
    pub fn cancel_intent_ix(&self, signer: &Pubkey, signer_usd: &Pubkey, intent: &Pubkey, rent_payer: &Pubkey) -> Instruction {
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::CancelIntent {}.data(),
            embr::accounts::CancelIntent {
                owner: *signer,
                intent: *intent,
                rent_payer: *rent_payer,
                exec: self.env.exec,
                exec_usd: self.env.exec_usd,
                owner_usd: *signer_usd,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
        )
    }

    // ---------------- agents ----------------

    pub fn create_allowance(&mut self, owner: &User, agent: &Pubkey, budget: u64, cap: u64, per_day: u8, end_ts: i64) -> Pubkey {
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
    pub fn agent_trade_ix(&self, agent: &Pubkey, owner: &User, side: u8, q: u64, max_price: u32, daily: bool, nonce: u64, m: Mkt) -> Instruction {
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

    pub fn agent_trade(&mut self, agent: &Keypair, owner: &User, side: u8, q: u64, max_price: u32, daily: bool, nonce: u64) -> Result<Vec<String>, String> {
        self.agent_trade_cu(agent, owner, side, q, max_price, daily, nonce).map(|(logs, _)| logs)
    }

    /// agent_trade on the series market, also returning the compute units used.
    pub fn agent_trade_cu(&mut self, agent: &Keypair, owner: &User, side: u8, q: u64, max_price: u32, daily: bool, nonce: u64) -> Result<(Vec<String>, u64), String> {
        let ix = self.agent_trade_ix(&agent.pubkey(), owner, side, q, max_price, daily, nonce, self.mkt(side));
        self.env.send_cu(&[ix], &[agent])
    }

    pub fn request_approval_ix(&self, agent: &Keypair, owner: &User, nonce: u64, side: u8, q: u64, max_price: u32, daily: bool, expires_ts: i64) -> Instruction {
        let allowance = self.allowance(&owner.key(), &agent.pubkey());
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::RequestApproval { nonce, side, q, max_price, daily, expires_ts }.data(),
            embr::accounts::RequestApproval {
                agent: agent.pubkey(),
                rent_payer: agent.pubkey(),
                allowance,
                series: self.series,
                approval: pda(&[APPROVAL_SEED, allowance.as_ref(), &nonce.to_le_bytes()]),
                system_program: anchor_lang::system_program::ID,
            }
            .to_account_metas(None),
        )
    }

    pub fn request_approval(&mut self, agent: &Keypair, owner: &User, nonce: u64, side: u8, q: u64, max_price: u32, daily: bool, expires_ts: i64) -> Pubkey {
        let ix = self.request_approval_ix(agent, owner, nonce, side, q, max_price, daily, expires_ts);
        self.env.ok(&[ix], &[agent]);
        let allowance = self.allowance(&owner.key(), &agent.pubkey());
        pda(&[APPROVAL_SEED, allowance.as_ref(), &nonce.to_le_bytes()])
    }

    /// approve_trade signed by `signer` acting as the owner of `owner`'s accounts. The Approval
    /// fields are passed in (`side`, `nonce`, `rent_payer`) so the builder also works for an
    /// approval that no longer exists.
    pub fn approve_ix_for(&self, signer: &Pubkey, owner: &User, agent: &Pubkey, approval: &Pubkey, side: u8, nonce: u64, approval_rent_payer: Pubkey, m: Mkt) -> Instruction {
        let side_mint = self.mint(side);
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::ApproveTrade {}.data(),
            embr::accounts::ApproveTrade {
                owner: *signer,
                rent_payer: *signer,
                allowance: self.allowance(&owner.key(), agent),
                approval: *approval,
                approval_rent_payer,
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

    /// approve_trade of a live approval against market `m`.
    pub fn approve_ix_on(&self, signer: &Pubkey, owner: &User, agent: &Pubkey, approval: &Pubkey, m: Mkt) -> Instruction {
        let ap: Approval = self.env.account(approval);
        self.approve_ix_for(signer, owner, agent, approval, ap.side, ap.nonce, ap.rent_payer, m)
    }

    /// approve_trade of a live approval against the series market of its side.
    pub fn approve_ix(&self, signer: &Pubkey, owner: &User, agent: &Pubkey, approval: &Pubkey) -> Instruction {
        let side = self.env.account::<Approval>(approval).side;
        self.approve_ix_on(signer, owner, agent, approval, self.mkt(side))
    }

    /// revoke_allowance by the owner: unspent escrow back, allowance closed.
    pub fn revoke(&mut self, owner: &User, agent: &Pubkey) {
        let ix = Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::RevokeAllowance {}.data(),
            embr::accounts::RevokeAllowance {
                owner: owner.key(),
                allowance: self.allowance(&owner.key(), agent),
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
