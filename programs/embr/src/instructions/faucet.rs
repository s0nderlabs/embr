//! Faucet: tUSD drip plus a small SOL drop, paid by a faucet operator (our server).
use anchor_lang::{prelude::*, system_program};
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{Mint, Token, TokenAccount},
};

use crate::{constants::*, error::EmbrError, events::*, state::*, util::*};

#[derive(Accounts)]
pub struct Faucet<'info> {
    /// One of config.faucet_operators; pays the fee and the SOL drop.
    #[account(mut)]
    pub operator: Signer<'info>,
    #[account(mut)]
    pub rent_payer: Signer<'info>,
    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = usd_mint @ EmbrError::BadMint,
        constraint = config.faucet_operators.contains(&operator.key()) @ EmbrError::NotFaucetOperator,
    )]
    pub config: Box<Account<'info, Config>>,
    /// CHECK: any wallet; receives tUSD (to its ATA) and lamports.
    #[account(mut)]
    pub recipient: SystemAccount<'info>,
    #[account(
        init_if_needed,
        payer = rent_payer,
        space = 8 + FaucetUser::INIT_SPACE,
        seeds = [DRIP_SEED, recipient.key().as_ref()],
        bump,
    )]
    pub faucet_user: Box<Account<'info, FaucetUser>>,
    #[account(mut)]
    pub usd_mint: Box<Account<'info, Mint>>,
    #[account(
        init_if_needed,
        payer = rent_payer,
        associated_token::mint = usd_mint,
        associated_token::authority = recipient,
        associated_token::token_program = token_program,
    )]
    pub recipient_usd: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn handle_faucet(ctx: Context<Faucet>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let a = &mut *ctx.accounts;
    require!(now >= a.faucet_user.next_drip_ts, EmbrError::FaucetCooldown);
    let amount = a.config.drip_amount;
    let lamports = a.config.drip_lamports;
    let total = a.config.faucet_dripped.checked_add(amount).ok_or(EmbrError::MathOverflow)?;
    require!(total <= a.config.faucet_cap_total, EmbrError::FaucetCapReached);

    a.config.faucet_dripped = total;
    let fu = &mut a.faucet_user;
    fu.next_drip_ts = now + a.config.drip_period_secs as i64;
    fu.total = fu.total.checked_add(amount).ok_or(EmbrError::MathOverflow)?;
    fu.bump = ctx.bumps.faucet_user;

    let bump = [a.config.bump];
    let seeds: &[&[u8]] = &[CONFIG_SEED, &bump];
    mint_tokens(
        &a.token_program.to_account_info(),
        &a.usd_mint.to_account_info(),
        &a.recipient_usd.to_account_info(),
        &a.config.to_account_info(),
        &[seeds],
        amount,
    )?;
    if lamports > 0 {
        system_program::transfer(
            CpiContext::new(
                a.system_program.key(),
                system_program::Transfer {
                    from: a.operator.to_account_info(),
                    to: a.recipient.to_account_info(),
                },
            ),
            lamports,
        )?;
    }
    emit!(FaucetDripped { recipient: a.recipient.key(), amount, lamports });
    Ok(())
}
