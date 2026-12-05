//! Shared LiteSVM harness for the embr integration tests. Drives the built program
//! (target/deploy/embr.so, from `anchor build`), deployed through the upgradeable loader with
//! the admin as upgrade authority so `initialize` accepts it.
#![allow(dead_code)]

pub mod cre;
pub mod phoenix;
pub mod world;

use {
    anchor_lang::{
        solana_program::{
            instruction::Instruction, program_option::COption, program_pack::Pack, pubkey::Pubkey,
        },
        AccountDeserialize, AnchorDeserialize, Discriminator, InstructionData, ToAccountMetas,
    },
    anchor_spl::token::spl_token,
    base64::Engine,
    embr::{constants::*, error::EmbrError, state::*},
    litesvm::LiteSVM,
    solana_account::Account,
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
};

pub const SOL: u64 = 1_000_000_000;
pub const BPF_UPGRADEABLE: Pubkey = anchor_lang::pubkey!("BPFLoaderUpgradeab1e11111111111111111111111");

pub fn pda(seeds: &[&[u8]]) -> Pubkey {
    Pubkey::find_program_address(seeds, &embr::id()).0
}

/// Anchor error code of a program error (6000 + index).
pub fn code(e: EmbrError) -> u32 {
    u32::from(e)
}

pub fn program_data_address() -> Pubkey {
    Pubkey::find_program_address(&[embr::id().as_ref()], &BPF_UPGRADEABLE).0
}

/// Clock of a GpuIndex registration.
#[derive(Clone, Copy, Debug)]
pub struct IndexClock {
    pub epoch_ts: i64,
    pub epoch_day: u32,
    pub day_secs: u32,
}

impl IndexClock {
    pub fn day_start(&self, d: u32) -> i64 {
        self.epoch_ts + (d as i64 - self.epoch_day as i64) * self.day_secs as i64
    }
}

pub struct Env {
    pub svm: LiteSVM,
    pub admin: Keypair,
    pub poster: Keypair,
    pub operator: Keypair,
    pub usd_mint: Pubkey,
    pub config: Pubkey,
    pub exec: Pubkey,
    pub exec_usd: Pubkey,
}

impl Env {
    /// Fresh LiteSVM with embr deployed; `admin` is its upgrade authority. Clock set to `t0`.
    pub fn new(t0: i64) -> Env {
        let mut svm = LiteSVM::new();
        let bytes = include_bytes!(concat!(env!("CARGO_TARGET_TMPDIR"), "/../deploy/embr.so"));
        svm.add_program(embr::id(), bytes).unwrap();
        let (admin, poster, operator) = (Keypair::new(), Keypair::new(), Keypair::new());
        for k in [&admin, &poster, &operator] {
            svm.airdrop(&k.pubkey(), 1_000 * SOL).unwrap();
        }
        // add_program deploys with no upgrade authority; make the admin the authority.
        // ProgramData metadata (bincode): tag u32 = 3 | slot u64 | Option<Pubkey> (1 + 32).
        let pd = program_data_address();
        let mut acc = svm.get_account(&pd).unwrap();
        acc.data[12] = 1;
        acc.data[13..45].copy_from_slice(admin.pubkey().as_ref());
        svm.set_account(pd, acc).unwrap();

        let config = pda(&[CONFIG_SEED]);
        let mut env = Env {
            svm,
            admin,
            poster,
            operator,
            usd_mint: Pubkey::default(),
            config,
            exec: pda(&[EXEC_SEED]),
            exec_usd: pda(&[EXEC_USD_SEED]),
        };
        env.set_time(t0);
        env.usd_mint = env.put_mint(config);
        env
    }

    pub fn send(&mut self, ixs: &[Instruction], signers: &[&Keypair]) -> Result<Vec<String>, String> {
        self.send_cu(ixs, signers).map(|(logs, _)| logs)
    }

    /// Like `send`, plus the compute units the transaction consumed.
    pub fn send_cu(&mut self, ixs: &[Instruction], signers: &[&Keypair]) -> Result<(Vec<String>, u64), String> {
        self.svm.expire_blockhash();
        let payer = signers[0].pubkey();
        let msg = Message::new_with_blockhash(ixs, Some(&payer), &self.svm.latest_blockhash());
        let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), signers).unwrap();
        match self.svm.send_transaction(tx) {
            Ok(meta) => Ok((meta.logs, meta.compute_units_consumed)),
            Err(e) => Err(format!("{:?} {:?}", e.err, e.meta.logs)),
        }
    }

    pub fn ok(&mut self, ixs: &[Instruction], signers: &[&Keypair]) -> Vec<String> {
        self.send(ixs, signers).unwrap_or_else(|e| panic!("tx failed: {e}"))
    }

    /// Expects the tx to fail with the given Anchor error code.
    pub fn fails(&mut self, ixs: &[Instruction], signers: &[&Keypair], code: u32) {
        match self.send(ixs, signers) {
            Ok(_) => panic!("expected error {code}, tx succeeded"),
            Err(e) => assert!(e.contains(&format!("Custom({code})")), "expected Custom({code}), got {e}"),
        }
    }

    pub fn set_time(&mut self, t: i64) {
        let mut c: anchor_lang::prelude::Clock = self.svm.get_sysvar();
        c.unix_timestamp = t;
        self.svm.set_sysvar(&c);
    }

    pub fn now(&self) -> i64 {
        self.svm.get_sysvar::<anchor_lang::prelude::Clock>().unix_timestamp
    }

    pub fn data(&self, k: &Pubkey) -> Vec<u8> {
        self.svm.get_account(k).expect("account missing").data
    }

    pub fn exists(&self, k: &Pubkey) -> bool {
        self.svm.get_account(k).map(|a| a.lamports > 0).unwrap_or(false)
    }

    pub fn account<T: AccountDeserialize>(&self, k: &Pubkey) -> T {
        T::try_deserialize(&mut &self.data(k)[..]).unwrap()
    }

    pub fn gpu_index(&self, gpu: &Pubkey) -> GpuIndex {
        bytemuck::pod_read_unaligned::<GpuIndex>(&self.data(gpu)[8..8 + GPU_INDEX_SPACE])
    }

    pub fn balance(&self, token_account: &Pubkey) -> u64 {
        spl_token::state::Account::unpack(&self.data(token_account)).unwrap().amount
    }

    pub fn put_mint(&mut self, authority: Pubkey) -> Pubkey {
        let k = Keypair::new().pubkey();
        let mut data = vec![0u8; spl_token::state::Mint::LEN];
        spl_token::state::Mint {
            mint_authority: COption::Some(authority),
            supply: 0,
            decimals: 6,
            is_initialized: true,
            freeze_authority: COption::None,
        }
        .pack_into_slice(&mut data);
        let lamports = self.svm.minimum_balance_for_rent_exemption(data.len());
        self.svm
            .set_account(k, Account { lamports, data, owner: spl_token::ID, executable: false, rent_epoch: 0 })
            .unwrap();
        k
    }

    pub fn put_token_account(&mut self, mint: Pubkey, owner: Pubkey) -> Pubkey {
        let k = Keypair::new().pubkey();
        let mut data = vec![0u8; spl_token::state::Account::LEN];
        spl_token::state::Account {
            mint,
            owner,
            amount: 0,
            delegate: COption::None,
            state: spl_token::state::AccountState::Initialized,
            is_native: COption::None,
            delegated_amount: 0,
            close_authority: COption::None,
        }
        .pack_into_slice(&mut data);
        let lamports = self.svm.minimum_balance_for_rent_exemption(data.len());
        self.svm
            .set_account(k, Account { lamports, data, owner: spl_token::ID, executable: false, rent_epoch: 0 })
            .unwrap();
        k
    }

    pub fn initialize_ix(&self, signer: &Pubkey, faucet_cap_total: u64) -> Instruction {
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::Initialize {
                params: embr::InitializeParams {
                    drip_amount: 1_000 * U,
                    drip_lamports: SOL / 10,
                    drip_period_secs: 86_400,
                    faucet_cap_total,
                    phoenix_program: PHOENIX_PROGRAM_ID,
                },
            }
            .data(),
            embr::accounts::Initialize {
                admin: *signer,
                program: embr::id(),
                program_data: program_data_address(),
                rent_payer: *signer,
                config: self.config,
                exec: self.exec,
                usd_mint: self.usd_mint,
                exec_usd: self.exec_usd,
                token_program: spl_token::ID,
                system_program: anchor_lang::system_program::ID,
            }
            .to_account_metas(None),
        )
    }

    pub fn initialize(&mut self, faucet_cap_total: u64) {
        let admin = self.admin.insecure_clone();
        let ix = self.initialize_ix(&admin.pubkey(), faucet_cap_total);
        self.ok(&[ix], &[&admin]);
    }

    #[allow(clippy::too_many_arguments)]
    pub fn set_roles_ix(
        &self,
        signer: &Pubkey,
        cre_forwarder: Pubkey,
        cre_transmitter: Pubkey,
        owner: [u8; 20],
        name: [u8; 10],
    ) -> Instruction {
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::SetRoles {
                faucet_operators: [self.operator.pubkey(), Pubkey::default()],
                cre_forwarder,
                cre_transmitter,
                cre_workflow_owner: owner,
                cre_workflow_name: name,
            }
            .data(),
            embr::accounts::SetRoles { admin: *signer, config: self.config }.to_account_metas(None),
        )
    }

    /// Registers `gpu_id` with the given clock; returns the GpuIndex address.
    pub fn register_gpu(&mut self, gpu_id: [u8; 8], demo: bool, clock: IndexClock, grace_secs: u32, first_day: u32) -> Pubkey {
        let admin = self.admin.insecure_clone();
        let gpu = pda(&[GPU_SEED, &gpu_id]);
        let mut label = [0u8; 16];
        label[..4].copy_from_slice(b"H100");
        let ix = Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::RegisterGpu {
                gpu_id,
                label,
                demo,
                day_secs: clock.day_secs,
                epoch_ts: clock.epoch_ts,
                epoch_day: clock.epoch_day,
                grace_secs,
                method_hash: [9; 32],
                first_day,
                posters: [self.poster.pubkey(), Pubkey::default()],
            }
            .data(),
            embr::accounts::RegisterGpu {
                admin: admin.pubkey(),
                rent_payer: admin.pubkey(),
                config: self.config,
                gpu_index: gpu,
                system_program: anchor_lang::system_program::ID,
            }
            .to_account_metas(None),
        );
        self.ok(&[ix], &[&admin]);
        gpu
    }

    pub fn post_fix_ix(&self, gpu: &Pubkey, poster: &Pubkey, day: u32, values: Vec<u32>, held_mask: u16) -> Instruction {
        Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::PostFix { day, values, held_mask, evidence_hash: [7; 32] }.data(),
            embr::accounts::PostFix { poster: *poster, gpu_index: *gpu }.to_account_metas(None),
        )
    }

    /// Posts `value` (5 fresh values) for day `day` at time `t`.
    pub fn post_at(&mut self, gpu: &Pubkey, day: u32, value: u32, t: i64) {
        let poster = self.poster.insecure_clone();
        self.set_time(t);
        let ix = self.post_fix_ix(gpu, &poster.pubkey(), day, vec![value; 5], 0);
        self.ok(&[ix], &[&poster]);
    }

    /// Posts `value` for every day from next_day up to (excluding) `until`, each right after it
    /// ends on the index's clock.
    pub fn post_until(&mut self, gpu: &Pubkey, clock: IndexClock, until: u32, value: u32) {
        let mut next = self.gpu_index(gpu).next_day;
        while next < until {
            self.post_at(gpu, next, value, clock.day_start(next + 1));
            next += 1;
        }
    }

    pub fn mint_float(&mut self, to: &Pubkey, amount: u64) {
        let admin = self.admin.insecure_clone();
        let ix = Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::MintFloat { amount }.data(),
            embr::accounts::MintFloat {
                admin: admin.pubkey(),
                config: self.config,
                usd_mint: self.usd_mint,
                to: *to,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
        );
        self.ok(&[ix], &[&admin]);
    }

    /// Lists `month` on `gpu` with fresh keypair mints; returns (series, long, short, vault).
    pub fn list_series(&mut self, gpu: &Pubkey, month: u32, payer: &Keypair) -> Result<(Pubkey, Pubkey, Pubkey, Pubkey), String> {
        let series = pda(&[SERIES_SEED, gpu.as_ref(), &month.to_le_bytes()]);
        let long_mint = self.put_mint(series);
        let short_mint = self.put_mint(series);
        let vault = pda(&[VAULT_SEED, series.as_ref()]);
        let ix = Instruction::new_with_bytes(
            embr::id(),
            &embr::instruction::ListSeries { month }.data(),
            embr::accounts::ListSeries {
                rent_payer: payer.pubkey(),
                config: self.config,
                gpu_index: *gpu,
                series,
                long_mint,
                short_mint,
                usd_mint: self.usd_mint,
                vault,
                exec: self.exec,
                exec_long_tok: pda(&[EXEC_TOK_SEED, long_mint.as_ref()]),
                exec_short_tok: pda(&[EXEC_TOK_SEED, short_mint.as_ref()]),
                token_program: spl_token::ID,
                system_program: anchor_lang::system_program::ID,
            }
            .to_account_metas(None),
        );
        self.send(&[ix], &[payer])?;
        Ok((series, long_mint, short_mint, vault))
    }
}

/// Every event of type `E` in the logs of one transaction, in order.
pub fn events<E: AnchorDeserialize + Discriminator>(logs: &[String]) -> Vec<E> {
    let mut out = Vec::new();
    for l in logs {
        let Some(b64) = l.strip_prefix("Program data: ") else { continue };
        let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(b64.trim()) else { continue };
        if bytes.len() >= 8 && bytes[..8] == *E::DISCRIMINATOR {
            out.push(E::deserialize(&mut &bytes[8..]).unwrap());
        }
    }
    out
}
