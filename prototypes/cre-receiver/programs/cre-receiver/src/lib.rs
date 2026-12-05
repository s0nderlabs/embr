//! embr P1 prototype: the smallest program that accepts a Chainlink CRE report
//! delivered by the Solana Keystone forwarder (or the CLI's mock forwarder),
//! validates who sent it, stores it and logs it. Throwaway: the real receiver is
//! `embr::on_report` (docs/CRE.md pins the interface).
//!
//! How the forwarder calls us (read from chainlink-solana keystone-forwarder):
//! - instruction data = sha256("global:on_report")[..8]
//!   ++ borsh(Vec<u8> metadata) ++ borsh(Vec<u8> report)
//! - accounts = [forwarder_state (ro), forwarder_authority (ro, SIGNER via
//!   invoke_signed, seeds ["forwarder", forwarder_state, receiver_program] under
//!   the forwarder program), then our own accounts (never signers)]
//! - metadata (64 bytes) = workflow_cid 32 | workflow_name 10 | workflow_owner 20 | report_id 2
//!
//! The CLI's mock forwarder (used by `cre workflow simulate --broadcast`) does NOT
//! verify DON signatures: anyone can call it and its forwarder_authority PDA will
//! sign for us. While we run on the mock forwarder, `transmitter` pins the key
//! that must sign the top-level forwarder instruction (read from the
//! instructions sysvar). Zero = off (production Keystone forwarder verifies the DON).
use anchor_lang::prelude::*;
use solana_instructions_sysvar::{load_current_index_checked, load_instruction_at_checked};

declare_id!("8DqKWo8ihN85eKCWXMK9M3evbWS1yoohTRy33oPXs3G5");

/// Forwarder metadata: raw_report[45..109].
pub const META_LEN: usize = 64;
pub const MAX_VALUES: usize = 16;

#[program]
pub mod cre_receiver {
    use super::*;

    /// Creates the config PDA. `forwarder_authority` is the PDA the forwarder
    /// signs with for THIS program (derive it off-chain from the forwarder
    /// program id + forwarder state). Zero owner/name = do not check.
    pub fn initialize(
        ctx: Context<Initialize>,
        forwarder_authority: Pubkey,
        workflow_owner: [u8; 20],
        workflow_name: [u8; 10],
        transmitter: Pubkey,
    ) -> Result<()> {
        let c = &mut ctx.accounts.config;
        c.admin = ctx.accounts.admin.key();
        c.forwarder_authority = forwarder_authority;
        c.workflow_owner = workflow_owner;
        c.workflow_name = workflow_name;
        c.transmitter = transmitter;
        c.bump = ctx.bumps.config;
        Ok(())
    }

    /// Admin: change the accepted forwarder authority and workflow identity.
    pub fn set_expect(
        ctx: Context<SetExpect>,
        forwarder_authority: Pubkey,
        workflow_owner: [u8; 20],
        workflow_name: [u8; 10],
        transmitter: Pubkey,
    ) -> Result<()> {
        let c = &mut ctx.accounts.config;
        c.forwarder_authority = forwarder_authority;
        c.workflow_owner = workflow_owner;
        c.workflow_name = workflow_name;
        c.transmitter = transmitter;
        Ok(())
    }

    /// Admin: create the storage PDA for one gpu_id. Must exist before a report
    /// arrives, because the forwarder never passes a signer that could pay rent.
    pub fn init_fix(ctx: Context<InitFix>, gpu_id: [u8; 8]) -> Result<()> {
        let f = &mut ctx.accounts.fix;
        f.gpu_id = gpu_id;
        f.bump = ctx.bumps.fix;
        Ok(())
    }

    /// Called by the forwarder through CPI.
    pub fn on_report(ctx: Context<OnReport>, metadata: Vec<u8>, report: Vec<u8>) -> Result<()> {
        let cfg = &ctx.accounts.config;
        // 1. Caller: only the forwarder program can sign for its PDA, and the
        //    PDA pins (forwarder program, forwarder state, this program).
        require_keys_eq!(
            ctx.accounts.forwarder_authority.key(),
            cfg.forwarder_authority,
            RxError::WrongForwarder
        );
        // 1b. Mock-forwarder phase: our transmitter must have signed the
        //     top-level instruction that led here.
        if cfg.transmitter != Pubkey::default() {
            let ixs = ctx.accounts.instructions.to_account_info();
            let cur = load_current_index_checked(&ixs)?;
            let top = load_instruction_at_checked(cur as usize, &ixs)?;
            require!(
                top.accounts.iter().any(|m| m.is_signer && m.pubkey == cfg.transmitter),
                RxError::WrongTransmitter
            );
        }
        // 2. Workflow identity from metadata.
        require!(metadata.len() >= 62, RxError::BadMetadata);
        let mut cid = [0u8; 32];
        cid.copy_from_slice(&metadata[0..32]);
        let mut name = [0u8; 10];
        name.copy_from_slice(&metadata[32..42]);
        let mut owner = [0u8; 20];
        owner.copy_from_slice(&metadata[42..62]);
        let mut report_id = [0u8; 2];
        if metadata.len() >= META_LEN {
            report_id.copy_from_slice(&metadata[62..64]);
        }
        if cfg.workflow_owner != [0u8; 20] {
            require!(owner == cfg.workflow_owner, RxError::WrongWorkflowOwner);
        }
        if cfg.workflow_name != [0u8; 10] {
            // name alone is not unique across owners: require the owner check too
            require!(cfg.workflow_owner != [0u8; 20], RxError::NameNeedsOwner);
            require!(name == cfg.workflow_name, RxError::WrongWorkflowName);
        }
        // 3. Payload.
        let r = FixReport::try_from_slice(&report).map_err(|_| error!(RxError::BadReport))?;
        let n = r.values.len();
        require!(n >= 1 && n <= MAX_VALUES, RxError::BadReport);

        let f = &mut ctx.accounts.fix;
        require!(f.gpu_id == r.gpu_id, RxError::WrongGpu);
        // 4. Replay / rollback guard: the mock forwarder has no replay protection, so a
        //    stored day only moves forward (embr's equivalent is day == next_day).
        require!(f.count == 0 || r.day > f.day, RxError::StaleDay);
        f.day = r.day;
        f.n = n as u8;
        f.values = [0u32; MAX_VALUES];
        f.values[..n].copy_from_slice(&r.values);
        f.evidence_hash = r.evidence_hash;
        f.workflow_cid = cid;
        f.workflow_name = name;
        f.workflow_owner = owner;
        f.report_id = report_id;
        f.metadata_len = metadata.len() as u16;
        f.count = f.count.saturating_add(1);
        let clock = Clock::get()?;
        f.posted_ts = clock.unix_timestamp;
        f.posted_slot = clock.slot;

        msg!(
            "cre_receiver: gpu={:?} day={} n={} v0={} meta_len={} report_len={}",
            r.gpu_id, r.day, n, r.values[0], metadata.len(), report.len()
        );
        emit!(ReportStored {
            forwarder_authority: ctx.accounts.forwarder_authority.key(),
            forwarder_state: ctx.accounts.state.key(),
            workflow_cid: cid,
            workflow_name: name,
            workflow_owner: owner,
            report_id,
            report: r,
        });
        Ok(())
    }
}

/// The report payload the workflow Borsh-encodes (same shape embr::on_report uses).
#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct FixReport {
    pub gpu_id: [u8; 8],
    pub day: u32,
    pub values: Vec<u32>,
    pub evidence_hash: [u8; 32],
}

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub forwarder_authority: Pubkey,
    pub workflow_owner: [u8; 20],
    pub workflow_name: [u8; 10],
    pub transmitter: Pubkey,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Fix {
    pub gpu_id: [u8; 8],
    pub day: u32,
    pub n: u8,
    pub values: [u32; MAX_VALUES],
    pub evidence_hash: [u8; 32],
    pub workflow_cid: [u8; 32],
    pub workflow_name: [u8; 10],
    pub workflow_owner: [u8; 20],
    pub report_id: [u8; 2],
    pub metadata_len: u16,
    pub count: u32,
    pub posted_ts: i64,
    pub posted_slot: u64,
    pub bump: u8,
}

/// Also keeps FixReport in the IDL so `cre generate-bindings solana` emits
/// `writeReportFromFixReport`.
#[event]
pub struct ReportStored {
    pub forwarder_authority: Pubkey,
    pub forwarder_state: Pubkey,
    pub workflow_cid: [u8; 32],
    pub workflow_name: [u8; 10],
    pub workflow_owner: [u8; 20],
    pub report_id: [u8; 2],
    pub report: FixReport,
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [b"cfg"], bump)]
    pub config: Account<'info, Config>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SetExpect<'info> {
    pub admin: Signer<'info>,
    #[account(mut, seeds = [b"cfg"], bump = config.bump, has_one = admin)]
    pub config: Account<'info, Config>,
}

#[derive(Accounts)]
#[instruction(gpu_id: [u8; 8])]
pub struct InitFix<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds = [b"cfg"], bump = config.bump, has_one = admin)]
    pub config: Account<'info, Config>,
    #[account(init, payer = admin, space = 8 + Fix::INIT_SPACE, seeds = [b"fix", gpu_id.as_ref()], bump)]
    pub fix: Account<'info, Fix>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct OnReport<'info> {
    /// CHECK: forwarder state; pinned indirectly through forwarder_authority.
    pub state: UncheckedAccount<'info>,
    /// PDA of the forwarder program, signed via invoke_signed.
    pub forwarder_authority: Signer<'info>,
    #[account(seeds = [b"cfg"], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [b"fix", fix.gpu_id.as_ref()], bump = fix.bump)]
    pub fix: Account<'info, Fix>,
    /// CHECK: the instructions sysvar (address-checked).
    #[account(address = solana_instructions_sysvar::ID)]
    pub instructions: UncheckedAccount<'info>,
}

#[error_code]
pub enum RxError {
    #[msg("forwarder_authority is not the configured forwarder PDA")]
    WrongForwarder,
    #[msg("metadata shorter than 62 bytes")]
    BadMetadata,
    #[msg("workflow owner mismatch")]
    WrongWorkflowOwner,
    #[msg("workflow name check requires an owner check")]
    NameNeedsOwner,
    #[msg("workflow name mismatch")]
    WrongWorkflowName,
    #[msg("report payload could not be decoded")]
    BadReport,
    #[msg("report gpu_id does not match the fix account")]
    WrongGpu,
    #[msg("configured transmitter did not sign the forwarder instruction")]
    WrongTransmitter,
    #[msg("report day is not newer than the stored day (replay or rollback)")]
    StaleDay,
}
