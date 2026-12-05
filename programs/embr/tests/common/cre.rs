//! Chainlink CRE mock forwarder harness shared by tests/test_cre.rs and tests/test_failures.rs:
//! the REAL mock forwarder binary (prototypes/cre-receiver/scripts/fetch-fixtures.sh,
//! git-ignored) and a builder for its `report` instruction, byte for byte as the CRE Solana
//! write capability builds it, with the forwarder state as a parameter so a second,
//! attacker-made state can be tried. Without the binary `CreWorld::new` returns None and the
//! caller skips.
#![allow(dead_code)]

use {
    super::*,
    anchor_lang::{
        prelude::AnchorSerialize,
        solana_program::{
            instruction::{AccountMeta, Instruction},
            pubkey::Pubkey,
        },
        InstructionData, ToAccountMetas,
    },
    embr::FixReport,
    sha2::{Digest, Sha256},
    solana_account::Account,
    solana_keypair::Keypair,
    solana_signer::Signer,
};

pub const MOCK_FWD: Pubkey = anchor_lang::pubkey!("7kuEAA3mSC1Tz8gQjnvH7bKFda9xSPRRin9SZbH49cNK");
pub const MOCK_STATE: Pubkey = anchor_lang::pubkey!("5Tipz3yhTBdVsDbaBxZkrp7Gjf3brGq5SKkxReefPMP7");
pub const IXS_SYSVAR: Pubkey = anchor_lang::pubkey!("Sysvar1nstructions1111111111111111111111111");
pub const CRE_GPU_ID: [u8; 8] = *b"H100SXM\0";
pub const WF_OWNER: [u8; 20] = [0xaa; 20];
pub const WF_NAME: [u8; 10] = *b"6974fe65d6";

pub fn sha(parts: &[&[u8]]) -> [u8; 32] {
    let mut h = Sha256::new();
    for p in parts {
        h.update(p);
    }
    h.finalize().into()
}

pub fn mock_forwarder_so() -> Option<Vec<u8>> {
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

/// The forwarder's authority PDA for (state, embr).
pub fn forwarder_authority(state: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"forwarder", state.as_ref(), embr::id().as_ref()], &MOCK_FWD).0
}

pub struct CreWorld {
    pub env: Env,
    pub transmitter: Keypair,
    pub gpu: Pubkey,
    pub clock: IndexClock,
    pub day: u32,
}

impl CreWorld {
    /// Real-clock index registered on Dec 4 2026; config pins forwarder authority of
    /// MOCK_STATE, the transmitter, workflow owner WF_OWNER and name WF_NAME.
    pub fn new() -> Option<CreWorld> {
        Self::with_workflow(WF_OWNER, WF_NAME)
    }

    /// As `new`, with the configured workflow `owner` / `name` (name all zero = any name).
    pub fn with_workflow(owner: [u8; 20], name: [u8; 10]) -> Option<CreWorld> {
        let so = mock_forwarder_so()?;
        let clock = IndexClock { epoch_ts: 0, epoch_day: 0, day_secs: 86_400 };
        let day = embr_math::days_from_civil(2026, 12, 4).unwrap() as u32;
        let mut env = Env::new(clock.day_start(day));
        env.svm.add_program(MOCK_FWD, &so).unwrap();
        let mut w = CreWorld { env, transmitter: Keypair::new(), gpu: Pubkey::default(), clock, day };
        w.add_forwarder_state(MOCK_STATE);
        w.env.initialize(1_000_000 * U);
        w.env.svm.airdrop(&w.transmitter.pubkey(), 10 * SOL).unwrap();
        let admin = w.env.admin.insecure_clone();
        let ix = w.env.set_roles_ix(&admin.pubkey(), forwarder_authority(&MOCK_STATE), w.transmitter.pubkey(), owner, name);
        w.env.ok(&[ix], &[&admin]);
        w.gpu = w.env.register_gpu(CRE_GPU_ID, false, clock, 3_600, day);
        Some(w)
    }

    /// A ForwarderState account (just its 8-byte Anchor discriminator) owned by the mock
    /// forwarder. Anyone can create one on devnet with the forwarder's `initialize`.
    pub fn add_forwarder_state(&mut self, state: Pubkey) {
        let data = sha(&[b"account:ForwarderState"])[..8].to_vec();
        self.env
            .svm
            .set_account(state, Account { lamports: 946_560, data, owner: MOCK_FWD, executable: false, rent_epoch: u64::MAX })
            .unwrap();
    }

    pub fn report(&self, day: u32, values: Vec<u32>, held_mask: u16) -> Vec<u8> {
        let mut v = Vec::new();
        FixReport { gpu_id: CRE_GPU_ID, day, values, held_mask, evidence_hash: [0xEE; 32] }.serialize(&mut v).unwrap();
        v
    }

    /// The forwarder's `report(data)` instruction through forwarder state `state`, transmitted
    /// (signed) by `transmitter`, claiming workflow `owner` / `name`.
    pub fn forwarder_ix(&self, state: Pubkey, transmitter: &Pubkey, owner: [u8; 20], name: [u8; 10], payload: &[u8]) -> Instruction {
        let config = self.env.config;
        let auth = forwarder_authority(&state);
        let account_hash = sha(&[state.as_ref(), auth.as_ref(), config.as_ref(), self.gpu.as_ref(), IXS_SYSVAR.as_ref()]);
        let mut raw = vec![1u8];
        raw.extend_from_slice(&[7u8; 32]); // execution id
        raw.extend_from_slice(&1_765_000_000u32.to_be_bytes()); // timestamp
        raw.extend_from_slice(&[0u8; 8]); // don id, don config version
        raw.extend_from_slice(&[0x11; 32]); // workflow cid
        raw.extend_from_slice(&name);
        raw.extend_from_slice(&owner);
        raw.extend_from_slice(&[0x00, 0x01]); // report id
        raw.extend_from_slice(&account_hash);
        raw.extend_from_slice(&(payload.len() as u32).to_le_bytes());
        raw.extend_from_slice(payload);
        let mut data_arg = vec![0u8]; // no signatures (mock forwarder)
        data_arg.extend_from_slice(&raw);
        data_arg.extend_from_slice(&[0u8; 96]); // report context
        let mut data = sha(&[b"global:report"])[..8].to_vec();
        data_arg.serialize(&mut data).unwrap();
        Instruction {
            program_id: MOCK_FWD,
            accounts: vec![
                AccountMeta::new_readonly(state, false),
                AccountMeta::new(*transmitter, true),
                AccountMeta::new_readonly(auth, false),
                AccountMeta::new_readonly(embr::id(), false),
                AccountMeta::new_readonly(anchor_lang::system_program::ID, false),
                AccountMeta::new_readonly(config, false),
                AccountMeta::new(self.gpu, false),
                AccountMeta::new_readonly(IXS_SYSVAR, false),
            ],
            data,
        }
    }

    /// on_report called directly (no forwarder CPI), `authority` signing the forwarder
    /// authority slot itself, with metadata claiming the configured workflow.
    pub fn direct_on_report_ix(&self, authority: &Pubkey, payload: Vec<u8>) -> Instruction {
        let mut metadata = vec![0x11; 32]; // workflow cid
        metadata.extend_from_slice(&WF_NAME);
        metadata.extend_from_slice(&WF_OWNER);
        metadata.extend_from_slice(&[0, 1]); // report id
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::OnReport { metadata, report: payload }.data(),
            embr::accounts::OnReport {
                forwarder_state: MOCK_STATE,
                forwarder_authority: *authority,
                config: self.env.config,
                gpu_index: self.gpu,
                instructions: IXS_SYSVAR,
            }
            .to_account_metas(None),
        )
    }

    /// Delivers `payload` through the configured state, signed by `signer`.
    pub fn deliver(&mut self, signer: &Keypair, owner: [u8; 20], name: [u8; 10], payload: &[u8]) -> Result<Vec<String>, String> {
        let ix = self.forwarder_ix(MOCK_STATE, &signer.pubkey(), owner, name, payload);
        self.env.send(&[ix], &[signer])
    }
}
