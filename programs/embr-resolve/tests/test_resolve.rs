//! embr-resolve against the real pm-AMM program (dumped from devnet by
//! tests/fixtures/fetch-fixtures.sh) in LiteSVM.
//!
//! The embr GpuIndex is written as raw account bytes built from embr's own `GpuIndex` type
//! (owner = embr program, discriminator, PDA address), so a layout drift fails these tests.
//! A "post" writes the ring slot exactly the way embr's post_fix / carry_fix leave it.

use {
    anchor_lang::{
        prelude::Clock,
        solana_program::{instruction::Instruction, program_option::COption, program_pack::Pack, pubkey::Pubkey},
        AccountDeserialize, Discriminator, InstructionData, ToAccountMetas,
    },
    anchor_spl::{associated_token::get_associated_token_address, token::spl_token},
    embr_resolve::{
        error::ResolveError,
        gpu::{GPU_INDEX_DISCRIMINATOR, GPU_INDEX_LEN},
        pm_amm::{self, types::Side},
        state::{Link, LINK_SEED, OUTCOME_NO, OUTCOME_YES, RESOLVER_SEED},
    },
    litesvm::LiteSVM,
    solana_account::Account,
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
};

const SOL: u64 = 1_000_000_000;
const U: u64 = 1_000_000;
const MPL: Pubkey = anchor_lang::pubkey!("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");

// Demo clock like embr's dH100: 600-second days carrying real dates.
const DAY_SECS: u32 = 600;
const EPOCH_DAY: u32 = 20_727; // 2026-10-01
const T0: i64 = 1_800_000_000;
const GRACE: u32 = 300;

fn code(e: ResolveError) -> u32 {
    u32::from(e)
}

fn fixture(name: &str) -> Vec<u8> {
    let p = format!("{}/tests/fixtures/{name}", env!("CARGO_MANIFEST_DIR"));
    std::fs::read(&p).unwrap_or_else(|_| panic!("{p} missing: run tests/fixtures/fetch-fixtures.sh"))
}

fn resolver_pda() -> Pubkey {
    Pubkey::find_program_address(&[RESOLVER_SEED], &embr_resolve::ID).0
}

fn link_pda(bet_vault: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[LINK_SEED, bet_vault.as_ref()], &embr_resolve::ID).0
}

fn pm(seeds: &[&[u8]]) -> Pubkey {
    Pubkey::find_program_address(seeds, &pm_amm::ID).0
}

fn metadata_pda(mint: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"metadata", MPL.as_ref(), mint.as_ref()], &MPL).0
}

struct Env {
    svm: LiteSVM,
    creator: Keypair,
    yes_bettor: Keypair,
    no_bettor: Keypair,
    mint: Pubkey,
    gpu: Pubkey,
    gpu_id: [u8; 8],
    next_vault_id: u64,
}

struct Vault {
    key: Pubkey,
    collateral: Pubkey,
    market: Pubkey,
    market_id: u64,
}

impl Env {
    fn new() -> Env {
        let mut svm = LiteSVM::new();
        svm.add_program(pm_amm::ID, &fixture("pm_amm.so")).unwrap();
        svm.add_program(MPL, &fixture("mpl_token_metadata.so")).unwrap();
        let so = include_bytes!(concat!(env!("CARGO_TARGET_TMPDIR"), "/../deploy/embr_resolve.so"));
        svm.add_program(embr_resolve::ID, so).unwrap();
        let (creator, yes_bettor, no_bettor) = (Keypair::new(), Keypair::new(), Keypair::new());
        for k in [&creator, &yes_bettor, &no_bettor] {
            svm.airdrop(&k.pubkey(), 100 * SOL).unwrap();
        }
        let mut env = Env {
            svm,
            creator,
            yes_bettor,
            no_bettor,
            mint: Pubkey::new_unique(),
            gpu: Pubkey::default(),
            gpu_id: *b"dH100\0\0\0",
            next_vault_id: 9_000_000_000,
        };
        env.set_time(T0);
        // A classic SPL mint standing in for test dollars (6 dp, no freeze authority).
        let mint = spl_token::state::Mint {
            mint_authority: COption::Some(Pubkey::new_unique()),
            supply: 1_000_000 * U,
            decimals: 6,
            is_initialized: true,
            freeze_authority: COption::None,
        };
        let mut data = vec![0u8; spl_token::state::Mint::LEN];
        mint.pack_into_slice(&mut data);
        let m = env.mint;
        env.put(m, spl_token::ID, data);
        for owner in [env.yes_bettor.pubkey(), env.no_bettor.pubkey(), env.creator.pubkey()] {
            env.give_tokens(&owner, 1_000 * U);
        }
        // The embr GpuIndex: days up to (and excluding) the current day are posted at $2.00.
        env.gpu = Pubkey::find_program_address(&[b"gpu", &env.gpu_id], &embr::ID).0;
        let today = env.today();
        env.write_index(|g| {
            g.next_day = EPOCH_DAY;
            for d in EPOCH_DAY..today {
                post(g, d, 2_000_000, 0);
            }
        });
        env
    }

    fn put(&mut self, key: Pubkey, owner: Pubkey, data: Vec<u8>) {
        let lamports = self.svm.minimum_balance_for_rent_exemption(data.len());
        self.svm.set_account(key, Account { lamports, data, owner, executable: false, rent_epoch: 0 }).unwrap();
    }

    fn give_tokens(&mut self, owner: &Pubkey, amount: u64) {
        let ata = get_associated_token_address(owner, &self.mint);
        let acc = spl_token::state::Account {
            mint: self.mint,
            owner: *owner,
            amount,
            delegate: COption::None,
            state: spl_token::state::AccountState::Initialized,
            is_native: COption::None,
            delegated_amount: 0,
            close_authority: COption::None,
        };
        let mut data = vec![0u8; spl_token::state::Account::LEN];
        acc.pack_into_slice(&mut data);
        self.put(ata, spl_token::ID, data);
    }

    fn balance(&self, owner: &Pubkey) -> u64 {
        let ata = get_associated_token_address(owner, &self.mint);
        spl_token::state::Account::unpack(&self.svm.get_account(&ata).unwrap().data).unwrap().amount
    }

    fn set_time(&mut self, t: i64) {
        let mut c: Clock = self.svm.get_sysvar();
        c.unix_timestamp = t;
        self.svm.set_sysvar(&c);
    }

    fn now(&self) -> i64 {
        self.svm.get_sysvar::<Clock>().unix_timestamp
    }

    fn day_start(d: u32) -> i64 {
        T0 - 30 * DAY_SECS as i64 + (d as i64 - EPOCH_DAY as i64) * DAY_SECS as i64
    }

    /// The index's current day (the clock's epoch puts day EPOCH_DAY 30 days before T0).
    fn today(&self) -> u32 {
        EPOCH_DAY + ((self.now() - Env::day_start(EPOCH_DAY)) / DAY_SECS as i64) as u32
    }

    /// Rewrites the GpuIndex account from embr's own zero-copy type.
    fn write_index(&mut self, f: impl FnOnce(&mut embr::state::GpuIndex)) {
        let mut g: embr::state::GpuIndex = match self.svm.get_account(&self.gpu) {
            Some(a) => bytemuck::pod_read_unaligned(&a.data[8..]),
            None => {
                let mut g: embr::state::GpuIndex = bytemuck::Zeroable::zeroed();
                g.gpu_id = self.gpu_id;
                g.label[..5].copy_from_slice(b"dH100");
                g.demo = 1;
                g.day_secs = DAY_SECS;
                g.epoch_day = EPOCH_DAY;
                g.epoch_ts = Env::day_start(EPOCH_DAY);
                g.grace_secs = GRACE;
                g.first_day = EPOCH_DAY;
                g.next_day = EPOCH_DAY;
                g.bump = Pubkey::find_program_address(&[b"gpu", &self.gpu_id], &embr::ID).1;
                g
            }
        };
        f(&mut g);
        let mut data = embr::state::GpuIndex::DISCRIMINATOR.to_vec();
        data.extend_from_slice(bytemuck::bytes_of(&g));
        assert_eq!(data.len(), GPU_INDEX_LEN);
        let gpu = self.gpu;
        self.put(gpu, embr::ID, data);
    }

    /// Posts days next_day..=day at `value` (status FULL), like embr's keeper would.
    fn post_through(&mut self, day: u32, value: u32) {
        self.write_index(|g| {
            for d in g.next_day..=day {
                post(g, d, value, 0);
            }
        });
    }

    fn send(&mut self, ixs: &[Instruction], signers: &[&Keypair]) -> Result<u64, String> {
        self.svm.expire_blockhash();
        let msg = Message::new_with_blockhash(ixs, Some(&signers[0].pubkey()), &self.svm.latest_blockhash());
        let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), signers).unwrap();
        match self.svm.send_transaction(tx) {
            Ok(meta) => Ok(meta.compute_units_consumed),
            Err(e) => Err(format!("{:?} {:?}", e.err, e.meta.logs)),
        }
    }

    fn ok(&mut self, ixs: &[Instruction], signers: &[&Keypair]) -> u64 {
        self.send(ixs, signers).unwrap_or_else(|e| panic!("tx failed: {e}"))
    }

    fn fails(&mut self, ixs: &[Instruction], signers: &[&Keypair], code: u32) {
        match self.send(ixs, signers) {
            Ok(_) => panic!("expected Custom({code}), tx succeeded"),
            Err(e) => assert!(e.contains(&format!("Custom({code})")), "expected Custom({code}), got {e}"),
        }
    }

    // ---------------- pm-AMM instructions (client built from its IDL) ----------------

    /// initialize_bet_vault: commit 60 s, market ends `market_end`, void grace `void_grace`.
    fn init_vault_ix(&mut self, resolver: Pubkey, market_end: i64, void_grace: i64) -> (Instruction, Vault) {
        let id = self.next_vault_id;
        self.next_vault_id += 1;
        let key = pm(&[b"bet_vault", &id.to_le_bytes()]);
        let collateral = get_associated_token_address(&key, &self.mint);
        let commit = 60i64;
        let market_id = id + 500;
        let ix = Instruction {
            program_id: pm_amm::ID,
            accounts: pm_amm::client::accounts::InitializeBetVault {
                authority: self.creator.pubkey(),
                bet_vault: key,
                collateral_mint: self.mint,
                vault_collateral: collateral,
                system_program: anchor_lang::system_program::ID,
                token_program: spl_token::ID,
                associated_token_program: anchor_spl::associated_token::ID,
            }
            .to_account_metas(None),
            data: pm_amm::client::args::InitializeBetVault {
                vault_id: id,
                name: "Will dH100 be above $2.05?".to_string(),
                commit_duration_secs: commit,
                market_duration_secs: market_end - self.now() - commit,
                min_total: 2 * U,
                lp_bps: 5_000,
                resolver,
                allowlist: vec![],
                void_grace_secs: void_grace,
            }
            .data(),
        };
        let market = pm(&[b"market", &market_id.to_le_bytes()]);
        (ix, Vault { key, collateral, market, market_id })
    }

    fn link_ix(&self, signer: &Pubkey, vault: &Vault, gpu: Pubkey, day: u32, strike: u32, above: bool) -> Instruction {
        Instruction {
            program_id: embr_resolve::ID,
            accounts: embr_resolve::accounts::LinkBetVault {
                creator: *signer,
                rent_payer: *signer,
                bet_vault: vault.key,
                gpu_index: gpu,
                resolver: resolver_pda(),
                link: link_pda(&vault.key),
                system_program: anchor_lang::system_program::ID,
            }
            .to_account_metas(None),
            data: embr_resolve::instruction::Link { day, strike, yes_if_above: above }.data(),
        }
    }

    fn resolve_ix(&self, cranker: &Pubkey, vault: &Vault) -> Instruction {
        Instruction {
            program_id: embr_resolve::ID,
            accounts: embr_resolve::accounts::Resolve {
                cranker: *cranker,
                link: link_pda(&vault.key),
                gpu_index: self.gpu,
                bet_vault: vault.key,
                market: vault.market,
                resolver: resolver_pda(),
                pm_amm_program: pm_amm::ID,
            }
            .to_account_metas(None),
            data: embr_resolve::instruction::Resolve {}.data(),
        }
    }

    fn commit_ix(&self, who: &Pubkey, vault: &Vault, side: Side, amount: u64) -> Instruction {
        Instruction {
            program_id: pm_amm::ID,
            accounts: pm_amm::client::accounts::BetCommit {
                signer: *who,
                bet_vault: vault.key,
                vault_collateral: vault.collateral,
                user_collateral: get_associated_token_address(who, &self.mint),
                position: pm(&[b"bet_position", vault.key.as_ref(), who.as_ref()]),
                system_program: anchor_lang::system_program::ID,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
            data: pm_amm::client::args::BetCommit { side, amount }.data(),
        }
    }

    fn launch_ix(&self, vault: &Vault) -> Instruction {
        let yes_mint = pm(&[b"yes_mint", vault.market.as_ref()]);
        let no_mint = pm(&[b"no_mint", vault.market.as_ref()]);
        Instruction {
            program_id: pm_amm::ID,
            accounts: pm_amm::client::accounts::LaunchBetVault {
                payer: self.creator.pubkey(),
                bet_vault: vault.key,
                market: vault.market,
                collateral_mint: self.mint,
                yes_mint,
                no_mint,
                market_vault: pm(&[b"vault", vault.market.as_ref()]),
                vault_collateral: vault.collateral,
                vault_lp_position: pm(&[b"lp", vault.market.as_ref(), vault.key.as_ref()]),
                yes_metadata: metadata_pda(&yes_mint),
                no_metadata: metadata_pda(&no_mint),
                token_metadata_program: MPL,
                system_program: anchor_lang::system_program::ID,
                token_program: spl_token::ID,
                rent: anchor_lang::prelude::rent::ID,
            }
            .to_account_metas(None),
            data: pm_amm::client::args::LaunchBetVault { market_id: vault.market_id }.data(),
        }
    }

    fn settle_ix(&self, vault: &Vault) -> Instruction {
        Instruction {
            program_id: pm_amm::ID,
            accounts: pm_amm::client::accounts::SettleBetVault {
                signer: self.creator.pubkey(),
                bet_vault: vault.key,
                market: vault.market,
                market_vault: pm(&[b"vault", vault.market.as_ref()]),
                vault_collateral: vault.collateral,
                vault_lp_position: pm(&[b"lp", vault.market.as_ref(), vault.key.as_ref()]),
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
            data: pm_amm::client::args::SettleBetVault {}.data(),
        }
    }

    fn claim_ix(&self, who: &Pubkey, vault: &Vault) -> Instruction {
        Instruction {
            program_id: pm_amm::ID,
            accounts: pm_amm::client::accounts::ClaimBet {
                signer: *who,
                bet_vault: vault.key,
                vault_collateral: vault.collateral,
                user_collateral: get_associated_token_address(who, &self.mint),
                position: pm(&[b"bet_position", vault.key.as_ref(), who.as_ref()]),
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
            data: pm_amm::client::args::ClaimBet {}.data(),
        }
    }

    fn market_winning_side(&self, vault: &Vault) -> u8 {
        let a = self.svm.get_account(&vault.market).unwrap();
        pm_amm::accounts::Market::try_deserialize(&mut a.data.as_slice()).unwrap().winning_side
    }

    fn link(&self, vault: &Vault) -> Link {
        let a = self.svm.get_account(&link_pda(&vault.key)).unwrap();
        Link::try_deserialize(&mut a.data.as_slice()).unwrap()
    }

    /// A linked, staked (10 YES vs 10 NO) and launched vault asking about `day`.
    /// The market closes one minute before the day ends.
    fn launched_vault(&mut self, day: u32, strike: u32, above: bool) -> Vault {
        let market_end = Env::day_start(day + 1) - 60;
        let (init, v) = self.init_vault_ix(resolver_pda(), market_end, 3_600);
        let link = self.link_ix(&self.creator.pubkey(), &v, self.gpu, day, strike, above);
        let creator = self.creator.insecure_clone();
        self.ok(&[init, link], &[&creator]);
        let (y, n) = (self.yes_bettor.insecure_clone(), self.no_bettor.insecure_clone());
        let c1 = self.commit_ix(&y.pubkey(), &v, Side::Yes, 10 * U);
        self.ok(&[c1], &[&y]);
        let c2 = self.commit_ix(&n.pubkey(), &v, Side::No, 10 * U);
        self.ok(&[c2], &[&n]);
        let t = self.now();
        self.set_time(t + 61);
        let l = self.launch_ix(&v);
        let cu = self.ok(&[cu_limit(1_400_000), l], &[&creator]);
        println!("pm-AMM launch_bet_vault CU: {cu}");
        v
    }
}

fn cu_limit(units: u32) -> Instruction {
    let mut data = vec![2u8];
    data.extend_from_slice(&units.to_le_bytes());
    Instruction {
        program_id: anchor_lang::pubkey!("ComputeBudget111111111111111111111111111111"),
        accounts: vec![],
        data,
    }
}

/// Writes day `d` into the ring the way embr's post_fix (status 0..2) or carry_fix (3) does.
fn post(g: &mut embr::state::GpuIndex, d: u32, value: u32, status: u8) {
    assert_eq!(d, g.next_day, "embr posts days in order");
    let slot = &mut g.ring[d as usize % 96];
    *slot = embr::state::Fix {
        posted_ts: 0,
        day: d,
        value,
        evidence_hash: [7u8; 32],
        status,
        flags: 0,
        n: if status == 3 { 0 } else { 6 },
        fresh: if status == 3 { 0 } else { 6 },
        pad: [0; 4],
    };
    if g.has_first == 0 {
        g.has_first = 1;
        g.first_value = value;
    }
    g.last_value = value;
    g.next_day = d + 1;
}

#[test]
fn reader_layout_matches_embr() {
    assert_eq!(embr::state::GpuIndex::DISCRIMINATOR, GPU_INDEX_DISCRIMINATOR.as_slice());
    assert_eq!(8 + core::mem::size_of::<embr::state::GpuIndex>(), GPU_INDEX_LEN);
    assert_eq!(embr::ID, embr_resolve::gpu::EMBR_PROGRAM_ID);
    assert_eq!(core::mem::offset_of!(embr::state::GpuIndex, next_day) + 8, 156);
    assert_eq!(core::mem::offset_of!(embr::state::GpuIndex, ring) + 8, 168);
    assert_eq!(core::mem::offset_of!(embr::state::GpuIndex, has_first) + 8, 165);
    assert_eq!(core::mem::offset_of!(embr::state::GpuIndex, bump) + 8, 166);
    assert_eq!(core::mem::offset_of!(embr::state::Fix, status), 48);
}

/// Above question, value above strike: YES. Full cycle: refuse early, resolve by a stranger,
/// refuse twice, then pm-AMM pays the YES bettor the pot and the NO bettor nothing.
#[test]
fn above_resolves_yes_and_pays_winner() {
    let mut env = Env::new();
    let day = env.today() + 1;
    let v = env.launched_vault(day, 2_050_000, true);
    let stranger = Keypair::new();
    env.svm.airdrop(&stranger.pubkey(), SOL).unwrap();

    // Market closed but the day is not posted: refused.
    env.set_time(Env::day_start(day + 1) + 10);
    let ix = env.resolve_ix(&stranger.pubkey(), &v);
    env.fails(std::slice::from_ref(&ix), &[&stranger], code(ResolveError::NotPostedYet));

    env.post_through(day, 2_100_000);
    let cu = env.ok(std::slice::from_ref(&ix), &[&stranger]);
    println!("resolve CU (incl. pm-AMM resolve_bet_vault CPI): {cu}");
    assert_eq!(env.market_winning_side(&v), 1, "pm-AMM market resolved YES");
    let l = env.link(&v);
    assert!(l.resolved);
    assert_eq!((l.outcome, l.fix_value, l.fix_status), (OUTCOME_YES, 2_100_000, 0));
    assert_eq!(l.resolved_by, stranger.pubkey());
    assert_eq!(l.market, v.market);

    // Twice: refused (our flag first; pm-AMM would refuse too).
    env.fails(&[ix], &[&stranger], code(ResolveError::AlreadyResolved));

    // pm-AMM pays out from our outcome.
    let s = env.settle_ix(&v);
    let creator = env.creator.insecure_clone();
    env.ok(&[s], &[&creator]);
    let (y, n) = (env.yes_bettor.insecure_clone(), env.no_bettor.insecure_clone());
    let (yb, nb) = (env.balance(&y.pubkey()), env.balance(&n.pubkey()));
    let c = env.claim_ix(&y.pubkey(), &v);
    env.ok(&[c], &[&y]);
    let won = env.balance(&y.pubkey()) - yb;
    println!("YES bettor staked 10, received {won} base units");
    assert!((19 * U..=20 * U).contains(&won), "YES bettor takes the 20 pot (minus fee dust): {won}");
    let c = env.claim_ix(&n.pubkey(), &v);
    let _ = env.send(&[c], &[&n]);
    assert_eq!(env.balance(&n.pubkey()), nb, "NO bettor gets nothing");
}

/// Above question, value below strike: NO.
#[test]
fn above_question_value_below_resolves_no() {
    let mut env = Env::new();
    let day = env.today() + 2;
    let v = env.launched_vault(day, 2_050_000, true);
    env.set_time(Env::day_start(day + 1) + 1);
    env.post_through(day, 1_990_000);
    let ix = env.resolve_ix(&env.yes_bettor.pubkey(), &v);
    let y = env.yes_bettor.insecure_clone();
    env.ok(&[ix], &[&y]);
    assert_eq!(env.market_winning_side(&v), 2);
    assert_eq!(env.link(&v).outcome, OUTCOME_NO);
}

/// Below question: value below strike resolves YES; value above resolves NO.
#[test]
fn below_question_both_sides() {
    let mut env = Env::new();
    let day = env.today() + 1;
    let low = env.launched_vault(day, 2_050_000, false);
    let high = env.launched_vault(day + 1, 2_050_000, false);
    let s = Keypair::new();
    env.svm.airdrop(&s.pubkey(), SOL).unwrap();
    env.set_time(Env::day_start(day + 2) + 1);
    env.write_index(|g| {
        for d in g.next_day..day {
            post(g, d, 2_000_000, 0);
        }
        post(g, day, 1_500_000, 1); // DEGRADED counts
        post(g, day + 1, 2_600_000, 0);
    });
    let (a, b) = (env.resolve_ix(&s.pubkey(), &low), env.resolve_ix(&s.pubkey(), &high));
    env.ok(&[a, b], &[&s]);
    assert_eq!(env.market_winning_side(&low), 1);
    assert_eq!(env.market_winning_side(&high), 2);
    assert_eq!(env.link(&low).fix_status, 1);
}

/// Equal to the strike: NO for an "above" question and for a "below" question.
#[test]
fn equality_resolves_no_both_ways() {
    let mut env = Env::new();
    let day = env.today() + 1;
    let above = env.launched_vault(day, 2_000_000, true);
    let below = env.launched_vault(day, 2_000_000, false);
    env.set_time(Env::day_start(day + 1) + 1);
    env.post_through(day, 2_000_000);
    let s = env.no_bettor.insecure_clone();
    let (a, b) = (env.resolve_ix(&s.pubkey(), &above), env.resolve_ix(&s.pubkey(), &below));
    env.ok(&[a, b], &[&s]);
    assert_eq!(env.market_winning_side(&above), 2);
    assert_eq!(env.market_winning_side(&below), 2);
}

/// A carried day (no fresh quorum, previous price carried by embr's carry_fix) still answers.
#[test]
fn carried_day_resolves() {
    let mut env = Env::new();
    let day = env.today() + 1;
    let v = env.launched_vault(day, 1_950_000, true);
    env.set_time(Env::day_start(day + 1) + GRACE as i64 + 1);
    env.write_index(|g| {
        for d in g.next_day..day {
            post(g, d, 2_000_000, 0);
        }
        post(g, day, 2_000_000, 3);
    });
    let s = env.no_bettor.insecure_clone();
    let ix = env.resolve_ix(&s.pubkey(), &v);
    env.ok(&[ix], &[&s]);
    let l = env.link(&v);
    assert_eq!((l.outcome, l.fix_status), (OUTCOME_YES, 3));
}

/// Nobody but our PDA can resolve: the vault's own creator is refused by pm-AMM itself.
#[test]
fn creator_cannot_pick_the_outcome() {
    let mut env = Env::new();
    let day = env.today() + 1;
    let v = env.launched_vault(day, 2_050_000, true);
    env.set_time(Env::day_start(day + 1) + 1);
    let ix = Instruction {
        program_id: pm_amm::ID,
        accounts: pm_amm::client::accounts::ResolveBetVault {
            resolver: env.creator.pubkey(),
            bet_vault: v.key,
            market: v.market,
        }
        .to_account_metas(None),
        data: pm_amm::client::args::ResolveBetVault { winning_side: Side::No }.data(),
    };
    let c = env.creator.insecure_clone();
    let e = env.send(&[ix], &[&c]).unwrap_err();
    assert!(e.contains("Custom("), "pm-AMM refuses a non-resolver: {e}");
    assert_eq!(env.market_winning_side(&v), 0);
}

/// Once the 96-day ring wraps over the day, the answer is gone: refused, never guessed.
#[test]
fn overwritten_day_is_refused() {
    let mut env = Env::new();
    let day = env.today() + 1;
    let v = env.launched_vault(day, 2_050_000, true);
    env.set_time(Env::day_start(day + 97) + 1);
    env.post_through(day + 96, 2_100_000);
    let s = env.no_bettor.insecure_clone();
    let ix = env.resolve_ix(&s.pubkey(), &v);
    env.fails(&[ix], &[&s], code(ResolveError::FixOverwritten));
}

#[test]
fn link_refusals() {
    let mut env = Env::new();
    let creator = env.creator.insecure_clone();
    let today = env.today();
    let day = today + 1;
    let end = Env::day_start(day + 1) - 60;

    // Resolver is not our PDA.
    let (init, v) = env.init_vault_ix(Pubkey::new_unique(), end, 3_600);
    env.ok(&[init], &[&creator]);
    let ix = env.link_ix(&creator.pubkey(), &v, env.gpu, day, 2_000_000, true);
    env.fails(&[ix], &[&creator], code(ResolveError::ResolverNotOurs));

    // Signer is not the vault's authority.
    let (init, v) = env.init_vault_ix(resolver_pda(), end, 3_600);
    env.ok(&[init], &[&creator]);
    let other = env.yes_bettor.insecure_clone();
    let mut ix = env.link_ix(&other.pubkey(), &v, env.gpu, day, 2_000_000, true);
    env.fails(&[ix.clone()], &[&other], code(ResolveError::NotVaultAuthority));

    // Day already posted / before the index.
    ix = env.link_ix(&creator.pubkey(), &v, env.gpu, today - 1, 2_000_000, true);
    env.fails(&[ix], &[&creator], code(ResolveError::DayAlreadyPosted));
    ix = env.link_ix(&creator.pubkey(), &v, env.gpu, EPOCH_DAY - 1, 2_000_000, true);
    env.fails(&[ix], &[&creator], code(ResolveError::DayBeforeIndex));

    // Strike outside the index range.
    ix = env.link_ix(&creator.pubkey(), &v, env.gpu, day, 50_000, true);
    env.fails(&[ix], &[&creator], code(ResolveError::BadStrike));

    // Market trades past the end of the day it asks about (asks about today, ends tomorrow).
    ix = env.link_ix(&creator.pubkey(), &v, env.gpu, today, 2_000_000, true);
    env.fails(&[ix], &[&creator], code(ResolveError::MarketOutlivesDay));

    // A fake index (right bytes, wrong owner) and a non-index embr-looking account.
    let fake = Pubkey::new_unique();
    let real = env.svm.get_account(&env.gpu).unwrap();
    env.put(fake, Pubkey::new_unique(), real.data.clone());
    ix = env.link_ix(&creator.pubkey(), &v, fake, day, 2_000_000, true);
    env.fails(&[ix], &[&creator], code(ResolveError::NotGpuIndex));
    env.put(fake, embr::ID, real.data.clone()); // embr-owned bytes at a non-PDA address
    ix = env.link_ix(&creator.pubkey(), &v, fake, day, 2_000_000, true);
    env.fails(&[ix], &[&creator], code(ResolveError::NotGpuIndex));

    // Good link, then a second link of the same vault is impossible (account exists).
    ix = env.link_ix(&creator.pubkey(), &v, env.gpu, day, 2_000_000, true);
    env.ok(&[ix], &[&creator]);
    ix = env.link_ix(&creator.pubkey(), &v, env.gpu, day, 2_500_000, false);
    assert!(env.send(&[ix], &[&creator]).is_err());
    assert_eq!(env.link(&v).strike, 2_000_000);

    // A vault that already holds a stake cannot be linked.
    let (init, v) = env.init_vault_ix(resolver_pda(), end, 3_600);
    env.ok(&[init], &[&creator]);
    let y = env.yes_bettor.insecure_clone();
    let c = env.commit_ix(&y.pubkey(), &v, Side::Yes, 2 * U);
    env.ok(&[c], &[&y]);
    ix = env.link_ix(&creator.pubkey(), &v, env.gpu, day, 2_000_000, true);
    env.fails(&[ix], &[&creator], code(ResolveError::VaultNotFresh));

    // Void grace shorter than (day end + index grace - market end): anyone could void first.
    let (init, v) = env.init_vault_ix(resolver_pda(), end, 300);
    env.ok(&[init], &[&creator]);
    ix = env.link_ix(&creator.pubkey(), &v, env.gpu, day, 2_000_000, true);
    env.fails(&[ix], &[&creator], code(ResolveError::VoidGraceTooShort));
}

/// An index that has never posted (has_first == 0) cannot be linked: embr's carry_fix refuses
/// to run before the first real post, so nobody could force the fix before the void opens.
#[test]
fn link_refuses_index_before_first_post() {
    let mut env = Env::new();
    env.write_index(|g| {
        g.has_first = 0;
        g.first_value = 0;
        g.last_value = 0;
        g.ring = [embr::state::Fix::default(); 96];
        g.next_day = g.first_day;
    });
    let creator = env.creator.insecure_clone();
    let day = env.today() + 1;
    let (init, v) = env.init_vault_ix(resolver_pda(), Env::day_start(day + 1) - 60, 3_600);
    let ix = env.link_ix(&creator.pubkey(), &v, env.gpu, day, 2_000_000, true);
    env.fails(&[init.clone(), ix], &[&creator], code(ResolveError::IndexNotStarted));

    // The same link passes once the index has posted its first day.
    let first = EPOCH_DAY;
    env.write_index(|g| post(g, first, 2_000_000, 0));
    let ix = env.link_ix(&creator.pubkey(), &v, env.gpu, day, 2_000_000, true);
    env.ok(&[init, ix], &[&creator]);
    assert_eq!(env.link(&v).day, day);
}

#[test]
fn link_cu() {
    let mut env = Env::new();
    let day = env.today() + 1;
    let (init, v) = env.init_vault_ix(resolver_pda(), Env::day_start(day + 1) - 60, 3_600);
    let c = env.creator.insecure_clone();
    env.ok(&[init], &[&c]);
    let ix = env.link_ix(&c.pubkey(), &v, env.gpu, day, 2_000_000, true);
    let cu = env.ok(&[ix], &[&c]);
    println!("link CU: {cu}");
    let l = env.link(&v);
    assert_eq!((l.day, l.strike, l.yes_if_above, l.outcome), (day, 2_000_000, true, 0));
    assert_eq!(l.gpu_id, *b"dH100\0\0\0");
}

/// resolve refuses a launched vault's wrong market, a wrong index and an unlaunched vault.
#[test]
fn resolve_refusals() {
    let mut env = Env::new();
    let day = env.today() + 1;
    let v = env.launched_vault(day, 2_050_000, true);
    let other = env.launched_vault(day, 2_050_000, true);
    // Unlaunched (linked, staked once, never launched).
    let (init, idle) = env.init_vault_ix(resolver_pda(), Env::day_start(day + 1) - 60, 3_600);
    let c = env.creator.insecure_clone();
    let link = env.link_ix(&c.pubkey(), &idle, env.gpu, day, 2_000_000, true);
    env.ok(&[init, link], &[&c]);
    env.set_time(Env::day_start(day + 1) + 1);
    env.post_through(day, 2_100_000);
    let s = env.no_bettor.insecure_clone();

    let mut ix = env.resolve_ix(&s.pubkey(), &v);
    ix.accounts[4].pubkey = other.market; // another vault's market
    env.fails(&[ix], &[&s], code(ResolveError::WrongMarket));

    let mut ix = env.resolve_ix(&s.pubkey(), &v);
    ix.accounts[2].pubkey = Pubkey::new_unique(); // not the linked index
    env.fails(&[ix], &[&s], 2001); // Anchor ConstraintHasOne

    let ix = env.resolve_ix(&s.pubkey(), &idle);
    assert!(env.send(&[ix], &[&s]).is_err(), "unlaunched vault cannot be resolved");

    // The good one still resolves afterwards.
    let ix = env.resolve_ix(&s.pubkey(), &v);
    env.ok(&[ix], &[&s]);
    assert_eq!(env.market_winning_side(&v), 1);
    assert_eq!(env.market_winning_side(&other), 0);
}
