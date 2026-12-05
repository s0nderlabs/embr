//! Index (daily price): post_fix, on_report, carry_fix.
use anchor_lang::prelude::*;
use solana_instructions_sysvar::{load_current_index_checked, load_instruction_at_checked};

use crate::{
    constants::*,
    error::{EmbrError, MathResultExt},
    events::*,
    state::*,
};

/// Shared by post_fix (keeper standby) and on_report (Chainlink CRE, `flags = FLAG_CRE`).
/// `held_mask` bit i set = values[i] was HELD (the cloud page could not be read fresh and the
/// last good value was repeated); status comes from the fresh count n - popcount(held_mask).
#[allow(clippy::too_many_arguments)]
fn record_fix(
    gpu: &mut GpuIndex,
    gpu_key: Pubkey,
    day: u32,
    values: &[u32],
    held_mask: u16,
    evidence_hash: [u8; 32],
    mut flags: u8,
    now: i64,
) -> Result<()> {
    require!(day == gpu.next_day, EmbrError::DayNotNext);
    let clock = gpu.clock();
    let next_start = clock.day_start(day.checked_add(1).ok_or(EmbrError::MathOverflow)?).embr()?;
    require!(now >= next_start, EmbrError::DayNotEnded);
    // Count (BadValueCount), then each value: on TICK, inside [P_MIN, P_MAX]; median + cent round.
    let fix = embr_math::fix_value(values).embr()?;
    let n = fix.n;
    // n <= MAX_VALUES = 16, so every valid mask fits a u16; bits at n and above must be clear.
    require!(n >= 16 || held_mask >> n == 0, EmbrError::BadHeldMask);
    let fresh = n - held_mask.count_ones() as u8;
    let status = embr_math::status_from_n(fresh as usize) as u8;
    if now > next_start + gpu.grace_secs as i64 {
        flags |= FLAG_LATE;
    }
    let value = fix.value;
    gpu.ring[day as usize % RING] =
        Fix { day, value, status, flags, n, fresh, posted_ts: now, evidence_hash, pad: [0; 4] };
    if gpu.has_first == 0 {
        gpu.has_first = 1;
        gpu.first_day = day;
        gpu.first_value = value;
    }
    gpu.next_day = day + 1;
    gpu.last_value = value;
    emit!(FixPosted { gpu: gpu_key, day, value, status, flags, n, fresh, held_mask, evidence_hash });
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// post_fix
// ---------------------------------------------------------------------------------------------

#[derive(Accounts)]
pub struct PostFix<'info> {
    pub poster: Signer<'info>,
    /// Must list `poster` in posters (checked in the handler).
    #[account(mut)]
    pub gpu_index: AccountLoader<'info, GpuIndex>,
}

pub fn handle_post_fix(
    ctx: Context<PostFix>,
    day: u32,
    values: Vec<u32>,
    held_mask: u16,
    evidence_hash: [u8; 32],
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let key = ctx.accounts.gpu_index.key();
    let mut g = ctx.accounts.gpu_index.load_mut()?;
    require!(g.posters.contains(&ctx.accounts.poster.key()), EmbrError::NotPoster);
    record_fix(&mut g, key, day, &values, held_mask, evidence_hash, 0, now)
}

// ---------------------------------------------------------------------------------------------
// on_report (Chainlink CRE forwarder)
// ---------------------------------------------------------------------------------------------

/// CRE report body (docs/CRE.md section 4), Borsh, little endian, decoded strictly (trailing
/// bytes fail). Max size with 16 values: 8 + 4 + 4 + 64 + 2 + 32 = 114 bytes (CRE payload cap 120).
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct FixReport {
    pub gpu_id: [u8; 8],
    pub day: u32,
    pub values: Vec<u32>,
    /// Bit i set = values[i] was HELD (same as post_fix).
    pub held_mask: u16,
    pub evidence_hash: [u8; 32],
}

/// Metadata = raw_report[45..109] = workflow_cid [32] | workflow_name [10] | workflow_owner [20]
/// | report_id [2] (observed length 64, docs/CRE.md section 3).
const META_NAME: usize = 32;
const META_OWNER: usize = 42;
const META_MIN_LEN: usize = 62;
/// Seed of the forwarder's authority PDA: `["forwarder", forwarder_state, receiver_program]`.
const FORWARDER_SEED: &[u8] = b"forwarder";

/// Chainlink Keystone forwarder programs (DON-signature checking), devnet and mainnet
/// (docs/CRE.md section 2). Any other forwarder program (the simulate-time mock forwarder)
/// requires the transmitter pin.
pub const KEYSTONE_FORWARDER_PROGRAMS: [Pubkey; 2] = [
    pubkey!("CXsKEJcs25TQEYU2e5jZ8QTPE3ffMLZhH6BWHrdcCCB5"),
    pubkey!("GFrSSvQXaVGkc6Nrr8y2msie6pivJkR1s2EnDk4et294"),
];
/// embr's forwarder_authority PDA under the devnet Keystone forwarder (docs/CRE.md section 2).
pub const KEYSTONE_AUTHORITY_DEVNET: Pubkey = pubkey!("EmSJisUfja7fkKGKntaLvv9VWGcCSCo1usJdc8a4Eitw");

#[derive(Accounts)]
pub struct OnReport<'info> {
    /// CHECK: forwarder state. Its owner is the forwarder program; `forwarder_authority` must be
    /// that program's PDA `["forwarder", forwarder_state, embr]` (checked in the handler).
    pub forwarder_state: UncheckedAccount<'info>,
    /// Forwarder authority PDA, signed by the forwarder's CPI; must equal config.cre_forwarder.
    pub forwarder_authority: Signer<'info>,
    #[account(
        seeds = [CONFIG_SEED],
        bump = config.bump,
        constraint = config.cre_forwarder != Pubkey::default()
            && config.cre_forwarder == forwarder_authority.key() @ EmbrError::NotForwarder,
    )]
    pub config: Box<Account<'info, Config>>,
    /// Must already exist (the forwarder cannot pay rent).
    #[account(mut)]
    pub gpu_index: AccountLoader<'info, GpuIndex>,
    /// CHECK: the instructions sysvar (address-checked), read for the transmitter pin.
    #[account(address = solana_instructions_sysvar::ID)]
    pub instructions: UncheckedAccount<'info>,
}

/// Transmitter pin: the top-level instruction that led here (the forwarder's `report`) must carry
/// `transmitter` as a signer. The forwarder CPI marks every forwarded account `is_signer = false`,
/// so the pin cannot be an extra Signer account of on_report; the instructions sysvar is the only
/// place the outer signer is visible (proven on devnet with the mock forwarder, docs/CRE.md 4).
fn check_transmitter(instructions: &AccountInfo, transmitter: &Pubkey) -> Result<()> {
    let cur = load_current_index_checked(instructions)?;
    let top = load_instruction_at_checked(cur as usize, instructions)?;
    require!(
        top.accounts.iter().any(|m| m.is_signer && m.pubkey == *transmitter),
        EmbrError::WrongTransmitter
    );
    Ok(())
}

pub fn handle_on_report(ctx: Context<OnReport>, metadata: Vec<u8>, report: Vec<u8>) -> Result<()> {
    let a = &ctx.accounts;
    let config = &a.config;

    // 1. Caller: forwarder_authority (== config.cre_forwarder, a signer) must be the authority PDA
    //    of forwarder_state's owner program for this receiver.
    let state = a.forwarder_state.to_account_info();
    let (expected, _) =
        Pubkey::find_program_address(&[FORWARDER_SEED, state.key.as_ref(), crate::ID.as_ref()], state.owner);
    require_keys_eq!(expected, a.forwarder_authority.key(), EmbrError::NotForwarder);

    // 2. Transmitter pin, fail closed: unless the forwarder program is Chainlink's Keystone
    //    forwarder (which verifies DON signatures itself), a configured transmitter must have
    //    signed the transaction. The mock forwarder checks nothing, so without the pin anyone
    //    could post a price through it.
    let keystone = KEYSTONE_FORWARDER_PROGRAMS.contains(state.owner);
    if !keystone || config.cre_transmitter != Pubkey::default() {
        require!(config.cre_transmitter != Pubkey::default(), EmbrError::BadWorkflow);
        check_transmitter(&a.instructions.to_account_info(), &config.cre_transmitter)?;
    }

    // 3. Workflow identity, fail closed: the owner must be configured and match; the name is
    //    checked when configured (names are only unique per owner).
    require!(metadata.len() >= META_MIN_LEN, EmbrError::BadWorkflow);
    require!(config.cre_workflow_owner != [0u8; 20], EmbrError::BadWorkflow);
    require!(metadata[META_OWNER..META_OWNER + 20] == config.cre_workflow_owner, EmbrError::BadWorkflow);
    let name_set = config.cre_workflow_name != [0u8; 10];
    if name_set {
        require!(metadata[META_NAME..META_NAME + 10] == config.cre_workflow_name, EmbrError::BadWorkflow);
    }

    // 4. Report body.
    let r = FixReport::try_from_slice(&report).map_err(|_| error!(EmbrError::BadReport))?;
    let now = Clock::get()?.unix_timestamp;
    let key = a.gpu_index.key();
    let mut g = a.gpu_index.load_mut()?;
    require!(r.gpu_id == g.gpu_id, EmbrError::BadReport);

    // 5. Same logic as post_fix, flagged CRE.
    record_fix(&mut g, key, r.day, &r.values, r.held_mask, r.evidence_hash, FLAG_CRE, now)?;
    emit!(CreReportReceived { gpu: key, forwarder_state: state.key(), report: r });
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// carry_fix
// ---------------------------------------------------------------------------------------------

#[derive(Accounts)]
pub struct CarryFix<'info> {
    /// Anyone after the grace period; a poster any time after the day ended.
    pub caller: Signer<'info>,
    #[account(mut)]
    pub gpu_index: AccountLoader<'info, GpuIndex>,
}

pub fn handle_carry_fix(ctx: Context<CarryFix>, day: u32) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let caller = ctx.accounts.caller.key();
    let key = ctx.accounts.gpu_index.key();
    let mut g = ctx.accounts.gpu_index.load_mut()?;
    // No carry before the first real post: before that the index simply has no days.
    require!(g.has_first == 1, EmbrError::DayNotNext);
    require!(day == g.next_day, EmbrError::DayNotNext);
    let next_start = g.clock().day_start(day.checked_add(1).ok_or(EmbrError::MathOverflow)?).embr()?;
    require!(now >= next_start, EmbrError::DayNotEnded);
    if !g.posters.contains(&caller) {
        require!(now >= next_start + g.grace_secs as i64, EmbrError::GraceNotOver);
    }
    let value = g.last_value;
    g.ring[day as usize % RING] = Fix {
        day,
        value,
        status: FIX_CARRIED,
        flags: 0,
        n: 0,
        fresh: 0,
        posted_ts: now,
        evidence_hash: [0; 32],
        pad: [0; 4],
    };
    g.next_day = day + 1;
    emit!(FixCarried { gpu: key, day, value });
    Ok(())
}
