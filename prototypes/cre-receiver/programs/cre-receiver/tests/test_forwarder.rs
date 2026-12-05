//! End-to-end in LiteSVM through Chainlink's REAL mock forwarder binary (the one
//! `cre workflow simulate --broadcast` calls on devnet). Fetch the fixtures first:
//!   ./scripts/fetch-fixtures.sh
//! The test builds the forwarder `report` instruction byte for byte the way the
//! CRE Solana write capability does, so it proves the CPI shape our on_report sees.
//!
//! Needs two binaries (both under the git-ignored target/): the mock forwarder
//! (`scripts/fetch-fixtures.sh`) and our program (`anchor build`). If either is
//! missing every test FAILS with a pointer, so a fresh clone cannot report 8 green
//! tests that checked nothing. Set `EMBR_SKIP_LITESVM=1` to skip them explicitly.
use {
    anchor_lang::{
        solana_program::instruction::{AccountMeta, Instruction},
        AccountDeserialize, AnchorSerialize, InstructionData, ToAccountMetas,
    },
    cre_receiver::{Fix, FixReport},
    litesvm::LiteSVM,
    sha2::{Digest, Sha256},
    solana_account::Account,
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
};

type Pk = anchor_lang::prelude::Pubkey;

const MOCK_FWD: &str = "7kuEAA3mSC1Tz8gQjnvH7bKFda9xSPRRin9SZbH49cNK";
const MOCK_STATE: &str = "5Tipz3yhTBdVsDbaBxZkrp7Gjf3brGq5SKkxReefPMP7";
const GPU: [u8; 8] = *b"H100SXM\0";
const OWNER: [u8; 20] = [0x11; 20];
const NAME: [u8; 10] = *b"a1b2c3d4e5";
const IXS: Pk = anchor_lang::pubkey!("Sysvar1nstructions1111111111111111111111111");

fn pk(s: &str) -> Pk {
    s.parse().unwrap()
}

const SKIP_VAR: &str = "EMBR_SKIP_LITESVM";

fn read_binary(rel: &str, how: &str) -> Option<Vec<u8>> {
    let path = format!("{}/../../{rel}", env!("CARGO_MANIFEST_DIR"));
    match std::fs::read(&path) {
        Ok(b) => Some(b),
        Err(e) if std::env::var(SKIP_VAR).as_deref() == Ok("1") => {
            eprintln!("SKIP ({SKIP_VAR}=1): {path}: {e}");
            None
        }
        Err(e) => panic!("{path}: {e}. {how}, or set {SKIP_VAR}=1 to skip these tests on purpose"),
    }
}

/// (mock forwarder .so, forwarder state account data, our program .so)
fn fixtures() -> Option<(Vec<u8>, Vec<u8>, Vec<u8>)> {
    let so = read_binary("target/fixtures/mock_forwarder.so", "run scripts/fetch-fixtures.sh")?;
    let rx = read_binary("target/deploy/cre_receiver.so", "run anchor build")?;
    // state account: 8-byte Anchor discriminator of ForwarderState, no fields
    let mut h = Sha256::new();
    h.update(b"account:ForwarderState");
    let state = h.finalize()[..8].to_vec();
    Some((so, state, rx))
}

fn disc(name: &str) -> [u8; 8] {
    let mut h = Sha256::new();
    h.update(format!("global:{name}").as_bytes());
    h.finalize()[..8].try_into().unwrap()
}

struct Env {
    svm: LiteSVM,
    admin: Keypair,
    transmitter: Keypair,
    fwd: Pk,
    state: Pk,
    auth: Pk,
    config: Pk,
    fix: Pk,
}

fn send(svm: &mut LiteSVM, ixs: &[Instruction], payer: &Keypair) -> Result<Vec<String>, Vec<String>> {
    let bh = svm.latest_blockhash();
    let msg = Message::new_with_blockhash(ixs, Some(&payer.pubkey()), &bh);
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), &[payer]).unwrap();
    let r = svm.send_transaction(tx).map(|m| m.logs).map_err(|e| e.meta.logs);
    svm.expire_blockhash();
    r
}

fn setup(owner: [u8; 20], name: [u8; 10]) -> Option<Env> {
    setup_with(owner, name, None)
}

fn setup_with(owner: [u8; 20], name: [u8; 10], pin_transmitter: Option<()>) -> Option<Env> {
    let (so, state_data, rx) = fixtures()?;
    let mut svm = LiteSVM::new();
    let fwd = pk(MOCK_FWD);
    let state = pk(MOCK_STATE);
    svm.add_program(fwd, &so).unwrap();
    svm.add_program(cre_receiver::id(), &rx).unwrap();
    svm.set_account(
        state,
        Account { lamports: 946_560, data: state_data, owner: fwd, executable: false, rent_epoch: u64::MAX },
    )
    .unwrap();
    let admin = Keypair::new();
    let transmitter = Keypair::new();
    svm.airdrop(&admin.pubkey(), 10_000_000_000).unwrap();
    svm.airdrop(&transmitter.pubkey(), 10_000_000_000).unwrap();

    let pinned = if pin_transmitter.is_some() { transmitter.pubkey() } else { Pk::default() };
    let (auth, _) = Pk::find_program_address(&[b"forwarder", state.as_ref(), cre_receiver::id().as_ref()], &fwd);
    let (config, _) = Pk::find_program_address(&[b"cfg"], &cre_receiver::id());
    let (fix, _) = Pk::find_program_address(&[b"fix", GPU.as_ref()], &cre_receiver::id());

    let init = Instruction::new_with_bytes(
        cre_receiver::id(),
        &cre_receiver::instruction::Initialize {
            forwarder_authority: auth,
            workflow_owner: owner,
            workflow_name: name,
            transmitter: pinned,
        }
        .data(),
        cre_receiver::accounts::Initialize {
            admin: admin.pubkey(),
            config,
            system_program: anchor_lang::system_program::ID,
        }
        .to_account_metas(None),
    );
    let init_fix = Instruction::new_with_bytes(
        cre_receiver::id(),
        &cre_receiver::instruction::InitFix { gpu_id: GPU }.data(),
        cre_receiver::accounts::InitFix {
            admin: admin.pubkey(),
            config,
            fix,
            system_program: anchor_lang::system_program::ID,
        }
        .to_account_metas(None),
    );
    send(&mut svm, &[init, init_fix], &admin).expect("setup");
    Some(Env { svm, admin, transmitter, fwd, state, auth, config, fix })
}

/// data = n_sigs(1)=0 | raw_report | report_context(96)
/// raw_report = version 1 | exec_id 32 | ts 4 | don_id 4 | don_cfg 4 | cid 32 | name 10 | owner 20 | report_id 2
///              | borsh ForwarderReport { account_hash [u8;32], payload Vec<u8> }
fn forwarder_ix(e: &Env, owner: [u8; 20], name: [u8; 10], payload: &[u8], hash_override: Option<[u8; 32]>) -> Instruction {
    let mut h = Sha256::new();
    for k in [e.state, e.auth, e.config, e.fix, IXS] {
        h.update(k.as_ref());
    }
    let account_hash: [u8; 32] = hash_override.unwrap_or_else(|| h.finalize().into());
    let mut raw = vec![1u8];
    raw.extend_from_slice(&[7u8; 32]); // workflow_execution_id
    raw.extend_from_slice(&1_765_000_000u32.to_be_bytes());
    raw.extend_from_slice(&[0u8; 8]); // don id + config version
    raw.extend_from_slice(&[0xC1; 32]); // workflow_cid
    raw.extend_from_slice(&name);
    raw.extend_from_slice(&owner);
    raw.extend_from_slice(&[0x00, 0x01]); // report_id
    raw.extend_from_slice(&account_hash);
    raw.extend_from_slice(&(payload.len() as u32).to_le_bytes());
    raw.extend_from_slice(payload);
    let mut data_arg = vec![0u8];
    data_arg.extend_from_slice(&raw);
    data_arg.extend_from_slice(&[0u8; 96]);
    let mut data = disc("report").to_vec();
    data_arg.serialize(&mut data).unwrap();
    Instruction {
        program_id: e.fwd,
        accounts: vec![
            AccountMeta::new_readonly(e.state, false),
            AccountMeta::new(e.transmitter.pubkey(), true),
            AccountMeta::new_readonly(e.auth, false),
            AccountMeta::new_readonly(cre_receiver::id(), false),
            AccountMeta::new_readonly(anchor_lang::system_program::ID, false),
            AccountMeta::new_readonly(e.config, false),
            AccountMeta::new(e.fix, false),
            AccountMeta::new_readonly(IXS, false),
        ],
        data,
    }
}

fn report_bytes() -> Vec<u8> {
    report_for_day(20_427)
}

fn report_for_day(day: u32) -> Vec<u8> {
    let mut v = Vec::new();
    FixReport { gpu_id: GPU, day, values: vec![5_560_000, 5_570_000], evidence_hash: [0xEE; 32] }
        .serialize(&mut v)
        .unwrap();
    v
}

/// Sends one forwarder report for `day`. `send` expires the blockhash after every tx,
/// so an identical report is a new transaction (a true replay through the mock forwarder).
fn deliver(e: &mut Env, day: u32) -> Result<Vec<String>, Vec<String>> {
    let ix = forwarder_ix(e, OWNER, NAME, &report_for_day(day), None);
    let t = e.transmitter.insecure_clone();
    send(&mut e.svm, &[ix], &t)
}

fn stored(e: &Env) -> Fix {
    let acc = e.svm.get_account(&e.fix).unwrap();
    Fix::try_deserialize(&mut acc.data.as_slice()).unwrap()
}

#[test]
fn mock_forwarder_delivers_and_we_store() {
    let Some(mut e) = setup(OWNER, NAME) else { return };
    let ix = forwarder_ix(&e, OWNER, NAME, &report_bytes(), None);
    let t = e.transmitter.insecure_clone();
    let logs = send(&mut e.svm, &[ix], &t).unwrap_or_else(|l| panic!("report failed: {l:#?}"));
    assert!(logs.iter().any(|l| l.contains("cre_receiver: gpu=")), "{logs:#?}");
    let acc = e.svm.get_account(&e.fix).unwrap();
    let f = Fix::try_deserialize(&mut acc.data.as_slice()).unwrap();
    assert_eq!(f.day, 20_427);
    assert_eq!(f.n, 2);
    assert_eq!(&f.values[..2], &[5_560_000, 5_570_000]);
    assert_eq!(f.evidence_hash, [0xEE; 32]);
    assert_eq!(f.workflow_cid, [0xC1; 32]);
    assert_eq!(f.workflow_name, NAME);
    assert_eq!(f.workflow_owner, OWNER);
    assert_eq!(f.report_id, [0, 1]);
    assert_eq!(f.metadata_len, 64);
    assert_eq!(f.count, 1);
    for l in &logs {
        println!("{l}");
    }
}

#[test]
fn wrong_workflow_owner_rejected() {
    let Some(mut e) = setup(OWNER, NAME) else { return };
    let ix = forwarder_ix(&e, [0x22; 20], NAME, &report_bytes(), None);
    let t = e.transmitter.insecure_clone();
    let logs = send(&mut e.svm, &[ix], &t).expect_err("must fail");
    assert!(logs.iter().any(|l| l.contains("WrongWorkflowOwner")), "{logs:#?}");
}

#[test]
fn wrong_workflow_name_rejected() {
    let Some(mut e) = setup(OWNER, NAME) else { return };
    let ix = forwarder_ix(&e, OWNER, *b"zzzzzzzzzz", &report_bytes(), None);
    let t = e.transmitter.insecure_clone();
    let logs = send(&mut e.svm, &[ix], &t).expect_err("must fail");
    assert!(logs.iter().any(|l| l.contains("WrongWorkflowName")), "{logs:#?}");
}

#[test]
fn account_hash_mismatch_rejected_by_forwarder() {
    let Some(mut e) = setup(OWNER, NAME) else { return };
    let ix = forwarder_ix(&e, OWNER, NAME, &report_bytes(), Some([9u8; 32]));
    let t = e.transmitter.insecure_clone();
    let logs = send(&mut e.svm, &[ix], &t).expect_err("must fail");
    assert!(logs.iter().any(|l| l.contains("InvalidAccountHash")), "{logs:#?}");
}

#[test]
fn direct_call_without_forwarder_rejected() {
    let Some(mut e) = setup(OWNER, NAME) else { return };
    // an attacker signs as "forwarder_authority" themselves
    let fake = Keypair::new();
    e.svm.airdrop(&fake.pubkey(), 1_000_000_000).unwrap();
    let mut meta = vec![0u8; 64];
    meta[32..42].copy_from_slice(&NAME);
    meta[42..62].copy_from_slice(&OWNER);
    let ix = Instruction::new_with_bytes(
        cre_receiver::id(),
        &cre_receiver::instruction::OnReport { metadata: meta, report: report_bytes() }.data(),
        cre_receiver::accounts::OnReport {
            state: e.state,
            forwarder_authority: fake.pubkey(),
            config: e.config,
            fix: e.fix,
            instructions: IXS,
        }
        .to_account_metas(None),
    );
    let logs = send(&mut e.svm, &[ix], &fake).expect_err("must fail");
    assert!(logs.iter().any(|l| l.contains("WrongForwarder")), "{logs:#?}");
    let _ = &e.admin;
}

#[test]
fn malformed_report_rejected() {
    let Some(mut e) = setup(OWNER, NAME) else { return };
    let ix = forwarder_ix(&e, OWNER, NAME, &[1, 2, 3], None);
    let t = e.transmitter.insecure_clone();
    let logs = send(&mut e.svm, &[ix], &t).expect_err("must fail");
    assert!(logs.iter().any(|l| l.contains("BadReport")), "{logs:#?}");
}

#[test]
fn pinned_transmitter_accepted() {
    let Some(mut e) = setup_with(OWNER, NAME, Some(())) else { return };
    let ix = forwarder_ix(&e, OWNER, NAME, &report_bytes(), None);
    let t = e.transmitter.insecure_clone();
    send(&mut e.svm, &[ix], &t).unwrap_or_else(|l| panic!("report failed: {l:#?}"));
}

#[test]
fn other_transmitter_rejected_when_pinned() {
    // anyone can call the mock forwarder; the pin stops a stranger's report
    let Some(mut e) = setup_with(OWNER, NAME, Some(())) else { return };
    let stranger = Keypair::new();
    e.svm.airdrop(&stranger.pubkey(), 1_000_000_000).unwrap();
    let mut ix = forwarder_ix(&e, OWNER, NAME, &report_bytes(), None);
    ix.accounts[1] = AccountMeta::new(stranger.pubkey(), true);
    let logs = send(&mut e.svm, &[ix], &stranger).expect_err("must fail");
    assert!(logs.iter().any(|l| l.contains("WrongTransmitter")), "{logs:#?}");
}

#[test]
fn replayed_same_day_rejected() {
    let Some(mut e) = setup(OWNER, NAME) else { return };
    deliver(&mut e, 20_427).unwrap_or_else(|l| panic!("first report failed: {l:#?}"));
    let logs = deliver(&mut e, 20_427).expect_err("replay must fail");
    assert!(logs.iter().any(|l| l.contains("StaleDay")), "{logs:#?}");
    let f = stored(&e);
    assert_eq!((f.day, f.count), (20_427, 1));
}

#[test]
fn older_day_cannot_roll_back() {
    let Some(mut e) = setup(OWNER, NAME) else { return };
    deliver(&mut e, 20_428).unwrap_or_else(|l| panic!("first report failed: {l:#?}"));
    let logs = deliver(&mut e, 20_427).expect_err("rollback must fail");
    assert!(logs.iter().any(|l| l.contains("StaleDay")), "{logs:#?}");
    let f = stored(&e);
    assert_eq!((f.day, f.count), (20_428, 1));
}

#[test]
fn next_day_accepted() {
    let Some(mut e) = setup(OWNER, NAME) else { return };
    deliver(&mut e, 20_427).unwrap_or_else(|l| panic!("day 1 failed: {l:#?}"));
    deliver(&mut e, 20_428).unwrap_or_else(|l| panic!("day 2 failed: {l:#?}"));
    let f = stored(&e);
    assert_eq!((f.day, f.count), (20_428, 2));
}
