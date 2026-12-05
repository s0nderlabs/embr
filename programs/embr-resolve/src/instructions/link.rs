//! `link`: record the question a pm-AMM bet vault asks of embr's index.
//!
//! The vault's authority signs, before anyone has staked, and the question can never change
//! afterwards (one Link per vault, no update instruction). The vault must already name our
//! `["pm_resolver"]` PDA as its resolver, so from this point no key can pick the outcome.
use anchor_lang::prelude::*;

use crate::error::ResolveError;
use crate::events::ForecastLinked;
use crate::gpu::{load_header, P_MAX, P_MIN};
use crate::pm_amm::accounts::BetVault;
use crate::state::*;

#[derive(Accounts)]
pub struct LinkBetVault<'info> {
    /// The bet vault's authority.
    pub creator: Signer<'info>,

    #[account(mut)]
    pub rent_payer: Signer<'info>,

    /// Owner (pm-AMM) and discriminator are checked by `Account`.
    #[account(constraint = bet_vault.authority == creator.key() @ ResolveError::NotVaultAuthority)]
    pub bet_vault: Box<Account<'info, BetVault>>,

    /// CHECK: validated as an embr GpuIndex by `gpu::load_header`.
    pub gpu_index: UncheckedAccount<'info>,

    /// CHECK: our resolver PDA (no data, never created); only its address is used.
    #[account(seeds = [RESOLVER_SEED], bump)]
    pub resolver: UncheckedAccount<'info>,

    #[account(
        init,
        payer = rent_payer,
        space = 8 + Link::INIT_SPACE,
        seeds = [LINK_SEED, bet_vault.key().as_ref()],
        bump,
    )]
    pub link: Box<Account<'info, Link>>,

    pub system_program: Program<'info, System>,
}

pub fn handle_link(ctx: Context<LinkBetVault>, day: u32, strike: u32, yes_if_above: bool) -> Result<()> {
    let v = &ctx.accounts.bet_vault;
    require_keys_eq!(v.resolver, ctx.accounts.resolver.key(), ResolveError::ResolverNotOurs);
    require!(
        !v.launched && !v.refunding && v.commit_count == 0 && v.yes_total == 0 && v.no_total == 0,
        ResolveError::VaultNotFresh
    );
    require!((P_MIN..=P_MAX).contains(&strike), ResolveError::BadStrike);

    let gpu_ai = ctx.accounts.gpu_index.to_account_info();
    let h = load_header(&gpu_ai)?;
    // embr's carry_fix only runs after the first real post, so before it nothing can force a
    // fix by day end + grace (the guarantee the void-grace check below relies on).
    require!(h.has_first, ResolveError::IndexNotStarted);
    require!(day >= h.first_day, ResolveError::DayBeforeIndex);
    require!(day >= h.next_day, ResolveError::DayAlreadyPosted);

    // No trading once the day being asked about is over.
    let day_end = h.day_end(day)?;
    require!(v.market_end_ts <= day_end, ResolveError::MarketOutlivesDay);
    // pm-AMM lets anyone void the vault at market_end_ts + void_grace_secs. That must not open
    // before embr's fix is due (day end + the index grace, after which anyone can carry_fix).
    let void_opens = v.market_end_ts.checked_add(v.void_grace_secs).ok_or(ResolveError::MathOverflow)?;
    let fix_due = day_end.checked_add(h.grace_secs as i64).ok_or(ResolveError::MathOverflow)?;
    require!(void_opens >= fix_due, ResolveError::VoidGraceTooShort);

    let now = Clock::get()?.unix_timestamp;
    let link = &mut ctx.accounts.link;
    link.kind = KIND_BET_VAULT;
    link.target = ctx.accounts.bet_vault.key();
    link.creator = ctx.accounts.creator.key();
    link.rent_payer = ctx.accounts.rent_payer.key();
    link.gpu_index = gpu_ai.key();
    link.gpu_id = h.gpu_id;
    link.day = day;
    link.strike = strike;
    link.yes_if_above = yes_if_above;
    link.created_ts = now;
    link.resolved = false;
    link.outcome = OUTCOME_OPEN;
    link.bump = ctx.bumps.link;

    emit!(ForecastLinked {
        link: link.key(),
        bet_vault: link.target,
        creator: link.creator,
        gpu_index: link.gpu_index,
        gpu_id: h.gpu_id,
        day,
        strike,
        yes_if_above,
        market_end_ts: ctx.accounts.bet_vault.market_end_ts,
    });
    Ok(())
}
