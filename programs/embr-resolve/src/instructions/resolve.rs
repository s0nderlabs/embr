//! `resolve`: anyone settles a linked bet vault from embr's posted price.
//!
//! Reads the day's record from the embr GpuIndex, compares it with the strike, and signs pm-AMM's
//! `resolve_bet_vault` as the `["pm_resolver"]` PDA. The outcome is computed here, never passed
//! in, so nobody (including embr's admin) chooses it.
use anchor_lang::prelude::*;

use crate::error::ResolveError;
use crate::events::ForecastResolved;
use crate::gpu::{load_header, read_fix};
use crate::pm_amm::{self, accounts::BetVault, program::PmAmm, types::Side};
use crate::state::*;

#[derive(Accounts)]
pub struct Resolve<'info> {
    /// Anyone. Recorded as `resolved_by`.
    pub cranker: Signer<'info>,

    #[account(
        mut,
        seeds = [LINK_SEED, bet_vault.key().as_ref()],
        bump = link.bump,
        has_one = gpu_index,
    )]
    pub link: Box<Account<'info, Link>>,

    /// CHECK: equal to link.gpu_index (has_one) and re-validated by `gpu::load_header`.
    pub gpu_index: UncheckedAccount<'info>,

    pub bet_vault: Box<Account<'info, BetVault>>,

    /// CHECK: must be the vault's market; pm-AMM checks it again (and its authority).
    #[account(mut, address = bet_vault.market @ ResolveError::WrongMarket)]
    pub market: UncheckedAccount<'info>,

    /// CHECK: our resolver PDA; signs the CPI through invoke_signed.
    #[account(seeds = [RESOLVER_SEED], bump)]
    pub resolver: UncheckedAccount<'info>,

    pub pm_amm_program: Program<'info, PmAmm>,
}

pub fn handle_resolve(ctx: Context<Resolve>) -> Result<()> {
    require!(!ctx.accounts.link.resolved, ResolveError::AlreadyResolved);
    require!(ctx.accounts.bet_vault.launched, ResolveError::NotLaunched);

    let gpu_ai = ctx.accounts.gpu_index.to_account_info();
    let h = load_header(&gpu_ai)?;
    let link = &ctx.accounts.link;
    let fix = read_fix(&gpu_ai, &h, link.day)?.ok_or(ResolveError::NotPostedYet)?;
    let yes = outcome_yes(fix.value, link.strike, link.yes_if_above);

    let bump = [ctx.bumps.resolver];
    let seeds: &[&[u8]] = &[RESOLVER_SEED, &bump];
    pm_amm::cpi::resolve_bet_vault(
        CpiContext::new_with_signer(
            ctx.accounts.pm_amm_program.key(),
            pm_amm::cpi::accounts::ResolveBetVault {
                resolver: ctx.accounts.resolver.to_account_info(),
                bet_vault: ctx.accounts.bet_vault.to_account_info(),
                market: ctx.accounts.market.to_account_info(),
            },
            &[seeds],
        ),
        if yes { Side::Yes } else { Side::No },
    )?;

    let now = Clock::get()?.unix_timestamp;
    let market = ctx.accounts.market.key();
    let cranker = ctx.accounts.cranker.key();
    let link = &mut ctx.accounts.link;
    link.resolved = true;
    link.outcome = if yes { OUTCOME_YES } else { OUTCOME_NO };
    link.fix_value = fix.value;
    link.fix_status = fix.status;
    link.fix_flags = fix.flags;
    link.fix_evidence_hash = fix.evidence_hash;
    link.resolved_ts = now;
    link.resolved_by = cranker;
    link.market = market;

    emit!(ForecastResolved {
        link: link.key(),
        bet_vault: link.target,
        market,
        gpu_index: link.gpu_index,
        day: link.day,
        value: fix.value,
        strike: link.strike,
        yes_if_above: link.yes_if_above,
        outcome: link.outcome,
        fix_status: fix.status,
        fix_flags: fix.flags,
        evidence_hash: fix.evidence_hash,
        resolved_by: cranker,
    });
    Ok(())
}
