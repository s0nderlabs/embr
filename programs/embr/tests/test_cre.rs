//! on_report end to end through Chainlink's REAL CRE mock forwarder binary (the program that
//! `cre workflow simulate --broadcast` calls on devnet), the same way the P1 prototype proved it
//! (docs/CRE.md). The forwarder `report` instruction is built byte for byte like the CRE Solana
//! write capability builds it, so this proves the CPI shape embr::on_report receives.
//!
//! Needs the third-party binary dumped by prototypes/cre-receiver/scripts/fetch-fixtures.sh
//! (git-ignored). Without it the tests print SKIP and pass; set EMBR_REQUIRE_CRE_FIXTURE=1 to make
//! a missing binary fail instead.
mod common;

use {
    anchor_lang::{
        prelude::AnchorSerialize,
        solana_program::{
            instruction::{AccountMeta, Instruction},
            pubkey::Pubkey,
        },
    },
    common::*,
    embr::{constants::*, error::EmbrError, events::FixPosted, FixReport},
    sha2::{Digest, Sha256},
    solana_account::Account,
    solana_keypair::Keypair,
    solana_signer::Signer,
};

const MOCK_FWD: Pubkey = anchor_lang::pubkey!("7kuEAA3mSC1Tz8gQjnvH7bKFda9xSPRRin9SZbH49cNK");
const MOCK_STATE: Pubkey = anchor_lang::pubkey!("5Tipz3yhTBdVsDbaBxZkrp7Gjf3brGq5SKkxReefPMP7");
const IXS: Pubkey = anchor_lang::pubkey!("Sysvar1nstructions1111111111111111111111111");
const GPU_ID: [u8; 8] = *b"H100SXM\0";
const OWNER: [u8; 20] = [0xaa; 20];
const NAME: [u8; 10] = *b"6974fe65d6";

fn mock_forwarder() -> Option<Vec<u8>> {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../prototypes/cre-receiver/target/fixtures/mock_forwarder.so");
    match std::fs::read(path) {
        Ok(b) => Some(b),
        Err(e) if std::env::var("EMBR_REQUIRE_CRE_FIXTURE").as_deref() == Ok("1") => panic!("{path}: {e}"),
        Err(e) => {
            eprintln!("SKIP: {path}: {e} (run prototypes/cre-receiver/scripts/fetch-fixtures.sh)");
            None
        }
    }
}

fn sha(parts: &[&[u8]]) -> [u8; 32] {
    let mut h = Sha256::new();
    for p in parts {
        h.update(p);
    }
    h.finalize().into()
}

struct Cre {
    env: Env,
    transmitter: Keypair,
    auth: Pubkey,
    gpu: Pubkey,
    clock: IndexClock,
    day: u32,
}

/// Program + mock forwarder + forwarder state; roles set with `pin` as transmitter pin.
fn setup(pin_transmitter: bool, owner: [u8; 20], name: [u8; 10]) -> Option<Cre> {
    let so = mock_forwarder()?;
    let clock = IndexClock { epoch_ts: 0, epoch_day: 0, day_secs: 86_400 };
    let day = embr_math::days_from_civil(2026, 12, 4).unwrap() as u32;
    let mut env = Env::new(clock.day_start(day));
    env.svm.add_program(MOCK_FWD, &so).unwrap();
    // ForwarderState: just its 8-byte Anchor discriminator.
    let state_data = sha(&[b"account:ForwarderState"])[..8].to_vec();
    env.svm
        .set_account(
            MOCK_STATE,
            Account { lamports: 946_560, data: state_data, owner: MOCK_FWD, executable: false, rent_epoch: u64::MAX },
        )
        .unwrap();
    env.initialize(1_000_000 * U);
    let transmitter = Keypair::new();
    env.svm.airdrop(&transmitter.pubkey(), 10 * SOL).unwrap();
    let auth = Pubkey::find_program_address(&[b"forwarder", MOCK_STATE.as_ref(), embr::id().as_ref()], &MOCK_FWD).0;
    let admin = env.admin.insecure_clone();
    let pin = if pin_transmitter { transmitter.pubkey() } else { Pubkey::default() };
    let ix = env.set_roles_ix(&admin.pubkey(), auth, pin, owner, name);
    env.ok(&[ix], &[&admin]);
    let gpu = env.register_gpu(GPU_ID, false, clock, 3_600, day);
    Some(Cre { env, transmitter, auth, gpu, clock, day })
}

fn report(day: u32, values: Vec<u32>, held_mask: u16) -> Vec<u8> {
    let mut v = Vec::new();
    FixReport { gpu_id: GPU_ID, day, values, held_mask, evidence_hash: [0xEE; 32] }.serialize(&mut v).unwrap();
    v
}

/// The forwarder's `report(data)` instruction: data = n_sigs 0 | raw_report | report_context 96,
/// raw_report = version | exec_id 32 | ts 4 | don_id 4 | don_cfg 4 | workflow_cid 32 | name 10 |
/// owner 20 | report_id 2 | borsh ForwarderReport { account_hash, payload }.
fn forwarder_ix(c: &Cre, owner: [u8; 20], name: [u8; 10], payload: &[u8]) -> Instruction {
    let config = c.env.config;
    let account_hash = sha(&[MOCK_STATE.as_ref(), c.auth.as_ref(), config.as_ref(), c.gpu.as_ref(), IXS.as_ref()]);
    let mut raw = vec![1u8];
    raw.extend_from_slice(&[7u8; 32]);
    raw.extend_from_slice(&1_765_000_000u32.to_be_bytes());
    raw.extend_from_slice(&[0u8; 8]);
    raw.extend_from_slice(&[0x11; 32]);
    raw.extend_from_slice(&name);
    raw.extend_from_slice(&owner);
    raw.extend_from_slice(&[0x00, 0x01]);
    raw.extend_from_slice(&account_hash);
    raw.extend_from_slice(&(payload.len() as u32).to_le_bytes());
    raw.extend_from_slice(payload);
    let mut data_arg = vec![0u8];
    data_arg.extend_from_slice(&raw);
    data_arg.extend_from_slice(&[0u8; 96]);
    let mut data = sha(&[b"global:report"])[..8].to_vec();
    data_arg.serialize(&mut data).unwrap();
    Instruction {
        program_id: MOCK_FWD,
        accounts: vec![
            AccountMeta::new_readonly(MOCK_STATE, false),
            AccountMeta::new(c.transmitter.pubkey(), true),
            AccountMeta::new_readonly(c.auth, false),
            AccountMeta::new_readonly(embr::id(), false),
            AccountMeta::new_readonly(anchor_lang::system_program::ID, false),
            AccountMeta::new_readonly(config, false),
            AccountMeta::new(c.gpu, false),
            AccountMeta::new_readonly(IXS, false),
        ],
        data,
    }
}

fn deliver(c: &mut Cre, signer: &Keypair, payload: &[u8]) -> Result<Vec<String>, String> {
    let mut ix = forwarder_ix(c, OWNER, NAME, payload);
    ix.accounts[1] = AccountMeta::new(signer.pubkey(), true);
    c.env.send(&[ix], &[signer])
}

fn expect_err(r: Result<Vec<String>, String>, e: EmbrError) {
    let want = format!("Custom({})", code(e));
    match r {
        Ok(_) => panic!("expected {want}, tx succeeded"),
        Err(s) => assert!(s.contains(&want), "expected {want}, got {s}"),
    }
}

#[test]
fn mock_forwarder_delivers_a_fix() {
    let Some(mut c) = setup(true, OWNER, NAME) else { return };
    let (day, gpu) = (c.day, c.gpu);
    // Day not ended yet.
    let t = c.transmitter.insecure_clone();
    expect_err(deliver(&mut c, &t, &report(day, vec![5_560_000], 0)), EmbrError::DayNotEnded);
    c.env.set_time(c.clock.day_start(day + 1) + 600);
    // 6 values, 2 HELD -> fresh 4 -> DEGRADED.
    let logs = deliver(&mut c, &t, &report(day, vec![5_560_000, 5_570_000, 5_550_000, 5_560_000, 5_600_000, 5_540_000], 0b11_0000))
        .unwrap();
    let ev = events::<FixPosted>(&logs);
    assert_eq!(ev.len(), 1);
    let f = c.env.gpu_index(&gpu).ring[day as usize % RING];
    assert_eq!((f.day, f.value, f.flags, f.n, f.fresh, f.status), (day, 5_560_000, FLAG_CRE, 6, 4, FIX_DEGRADED));
    assert_eq!((ev[0].fresh, ev[0].held_mask), (4, 0b11_0000));
    let rx = events::<embr::events::CreReportReceived>(&logs);
    assert_eq!(rx.len(), 1);
    assert_eq!((rx[0].gpu, rx[0].forwarder_state, rx[0].report.day, rx[0].report.held_mask), (gpu, MOCK_STATE, day, 0b11_0000));
    // Replay of the same day through the mock forwarder (no replay guard there) is refused.
    expect_err(deliver(&mut c, &t, &report(day, vec![5_560_000], 0)), EmbrError::DayNotNext);
    // Wrong gpu id, bad held mask, trailing bytes.
    c.env.set_time(c.clock.day_start(day + 2) + 600);
    let mut other = report(day + 1, vec![5_560_000], 0);
    other[0] = b'X';
    expect_err(deliver(&mut c, &t, &other), EmbrError::BadReport);
    expect_err(deliver(&mut c, &t, &report(day + 1, vec![5_560_000; 2], 0b100)), EmbrError::BadHeldMask);
    let mut trailing = report(day + 1, vec![5_560_000], 0);
    trailing.push(0);
    expect_err(deliver(&mut c, &t, &trailing), EmbrError::BadReport);
    deliver(&mut c, &t, &report(day + 1, vec![5_560_000; 5], 0)).unwrap();
    assert_eq!(c.env.gpu_index(&gpu).ring[(day + 1) as usize % RING].status, FIX_FULL);
}

#[test]
fn transmitter_pin_stops_strangers() {
    let Some(mut c) = setup(true, OWNER, NAME) else { return };
    c.env.set_time(c.clock.day_start(c.day + 1) + 600);
    let stranger = Keypair::new();
    c.env.svm.airdrop(&stranger.pubkey(), SOL).unwrap();
    let day = c.day;
    expect_err(deliver(&mut c, &stranger, &report(day, vec![5_560_000], 0)), EmbrError::WrongTransmitter);
}

#[test]
fn cre_config_fails_closed() {
    // set_roles refuses a mock forwarder without a transmitter pin, and any forwarder without a
    // workflow owner; the Keystone forwarder (DON signatures) may run without a pin.
    let Some(mut c) = setup(true, OWNER, NAME) else { return };
    let admin = c.env.admin.insecure_clone();
    let pin = c.transmitter.pubkey();
    let ix = c.env.set_roles_ix(&admin.pubkey(), c.auth, Pubkey::default(), OWNER, NAME);
    expect_err(c.env.send(&[ix], &[&admin]), EmbrError::BadParams);
    let ix = c.env.set_roles_ix(&admin.pubkey(), c.auth, pin, [0; 20], [0; 10]);
    expect_err(c.env.send(&[ix], &[&admin]), EmbrError::BadParams);
    let ix = c.env.set_roles_ix(&admin.pubkey(), c.auth, pin, [0; 20], NAME);
    expect_err(c.env.send(&[ix], &[&admin]), EmbrError::BadParams);
    let keystone = embr::instructions::index::KEYSTONE_AUTHORITY_DEVNET;
    let ix = c.env.set_roles_ix(&admin.pubkey(), keystone, Pubkey::default(), OWNER, NAME);
    c.env.send(&[ix], &[&admin]).unwrap();
    // With the CRE forwarder switched off entirely, on_report is refused at the account check.
    let ix = c.env.set_roles_ix(&admin.pubkey(), Pubkey::default(), Pubkey::default(), [0; 20], [0; 10]);
    c.env.send(&[ix], &[&admin]).unwrap();
    c.env.set_time(c.clock.day_start(c.day + 1) + 600);
    let t = c.transmitter.insecure_clone();
    let day = c.day;
    expect_err(deliver(&mut c, &t, &report(day, vec![5_560_000], 0)), EmbrError::NotForwarder);
}

#[test]
fn workflow_identity_checked() {
    let Some(mut c) = setup(true, OWNER, NAME) else { return };
    c.env.set_time(c.clock.day_start(c.day + 1) + 600);
    let t = c.transmitter.insecure_clone();
    let payload = report(c.day, vec![5_560_000], 0);
    let ix = forwarder_ix(&c, [0xbb; 20], NAME, &payload);
    expect_err(c.env.send(&[ix], &[&t]), EmbrError::BadWorkflow);
    let ix = forwarder_ix(&c, OWNER, *b"0000000000", &payload);
    expect_err(c.env.send(&[ix], &[&t]), EmbrError::BadWorkflow);
    // Owner only configured: any name passes.
    let Some(mut c) = setup(true, OWNER, [0; 10]) else { return };
    c.env.set_time(c.clock.day_start(c.day + 1) + 600);
    let t = c.transmitter.insecure_clone();
    let ix = forwarder_ix(&c, OWNER, *b"0000000000", &report(c.day, vec![5_560_000], 0));
    c.env.send(&[ix], &[&t]).unwrap();
}

#[test]
fn direct_call_without_forwarder_rejected() {
    let Some(mut c) = setup(true, OWNER, NAME) else { return };
    c.env.set_time(c.clock.day_start(c.day + 1) + 600);
    // An attacker calls on_report directly, signing forwarder_authority with its own key.
    let attacker = Keypair::new();
    c.env.svm.airdrop(&attacker.pubkey(), SOL).unwrap();
    let mut meta = vec![0x11; 32];
    meta.extend_from_slice(&NAME);
    meta.extend_from_slice(&OWNER);
    meta.extend_from_slice(&[0, 1]);
    let ix = Instruction::new_with_bytes(
        embr::id(),
        &anchor_lang::InstructionData::data(&embr::instruction::OnReport {
            metadata: meta,
            report: report(c.day, vec![5_560_000], 0),
        }),
        anchor_lang::ToAccountMetas::to_account_metas(
            &embr::accounts::OnReport {
                forwarder_state: MOCK_STATE,
                forwarder_authority: attacker.pubkey(),
                config: c.env.config,
                gpu_index: c.gpu,
                instructions: IXS,
            },
            None,
        ),
    );
    expect_err(c.env.send(&[ix], &[&attacker]), EmbrError::NotForwarder);
}
