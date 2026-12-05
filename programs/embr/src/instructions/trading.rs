//! Trading through Phoenix: intents ("If..." triggers), AI agent allowances and approvals.
//!
//! Escrow for intents and allowances lives in `exec_usd` (owned by the Exec PDA), accounted
//! per Intent / AgentAllowance. The Phoenix Swap CPI itself (trader = Exec PDA, IOC, full fill,
//! limit = max_price) is TODO(phoenix): it lands once the CPI prototype answers. Until then the
//! three trade handlers run every check and then fail with NotImplemented.
use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::{constants::*, error::EmbrError, events::*, state::*, util::*};

fn exec_signer(bump: &[u8; 1]) -> [&[u8]; 2] {
    [EXEC_SEED, bump.as_ref()]
}

/// Market for `side` must be set on the series and match the passed account.
fn check_side_market(series: &Series, side: u8, market: &Pubkey) -> Result<()> {
    let expected = if side == SIDE_LONG { series.long_market } else { series.short_market };
    require!(expected != Pubkey::default() && expected == *market, EmbrError::BadMarket);
    Ok(())
}

/// Shared validation of a buy routed through Phoenix.
fn check_trade(series: &Series, side: u8, q: u64, max_price: u32) -> Result<u64> {
    check_side(side)?;
    check_trade_q(q)?;
    check_price(max_price)?;
    require!(!series.is_final(), EmbrError::MonthFinal);
    escrow_for(max_price, q)
}

// ---------------------------------------------------------------------------------------------
// create_intent / cancel_intent / expire_intent
// ---------------------------------------------------------------------------------------------

#[derive(Accounts)]
#[instruction(nonce: u64)]
pub struct CreateIntent<'info> {
    pub owner: Signer<'info>,
    #[account(mut)]
    pub rent_payer: Signer<'info>,
    #[account(address = series.gpu_index @ EmbrError::BadAccount)]
    pub gpu_index: AccountLoader<'info, GpuIndex>,
    #[account(seeds = [SERIES_SEED, series.gpu_index.as_ref(), &series.month.to_le_bytes()], bump = series.bump)]
    pub series: Box<Account<'info, Series>>,
    #[account(
        init,
        payer = rent_payer,
        space = 8 + Intent::INIT_SPACE,
        seeds = [INTENT_SEED, owner.key().as_ref(), &nonce.to_le_bytes()],
        bump,
    )]
    pub intent: Box<Account<'info, Intent>>,
    #[account(mut, token::mint = exec_usd.mint, token::authority = owner)]
    pub owner_usd: Box<Account<'info, TokenAccount>>,
    #[account(seeds = [EXEC_SEED], bump = exec.bump)]
    pub exec: Box<Account<'info, Exec>>,
    #[account(mut, seeds = [EXEC_USD_SEED], bump = exec.exec_usd_bump)]
    pub exec_usd: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[allow(clippy::too_many_arguments)]
pub fn handle_create_intent(
    ctx: Context<CreateIntent>,
    nonce: u64,
    position_nonce: u64,
    side: u8,
    q: u64,
    trigger_kind: u8,
    trigger_value: u32,
    max_price: u32,
    daily: bool,
    expiry: i64,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let escrow = check_trade(&ctx.accounts.series, side, q, max_price)?;
    require!(trigger_kind == TRIGGER_ABOVE || trigger_kind == TRIGGER_BELOW, EmbrError::BadParams);
    check_price(trigger_value)?;
    require!(expiry > now, EmbrError::IntentExpired);
    require!(ctx.accounts.owner_usd.amount >= escrow, EmbrError::InsufficientFunds);

    let a = &ctx.accounts;
    transfer_tokens(
        &a.token_program.to_account_info(),
        &a.owner_usd.to_account_info(),
        &a.exec_usd.to_account_info(),
        &a.owner.to_account_info(),
        &[],
        escrow,
    )?;

    let created_day = a.gpu_index.load()?.next_day;
    let (owner, series, rent_payer, intent_key) = (a.owner.key(), a.series.key(), a.rent_payer.key(), a.intent.key());
    let i = &mut ctx.accounts.intent;
    i.owner = owner;
    i.series = series;
    i.rent_payer = rent_payer;
    i.nonce = nonce;
    i.position_nonce = position_nonce;
    i.side = side;
    i.q = q;
    i.trigger_kind = trigger_kind;
    i.trigger_value = trigger_value;
    i.max_price = max_price;
    i.daily = daily;
    i.expiry = expiry;
    i.created_day = created_day;
    i.escrow = escrow;
    i.bump = ctx.bumps.intent;
    i.reserved = [0; 64];
    emit!(IntentCreated {
        intent: intent_key,
        owner,
        series,
        side,
        q,
        trigger_kind,
        trigger_value,
        max_price,
        daily,
        expiry,
        created_day,
        escrow,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct CancelIntent<'info> {
    pub owner: Signer<'info>,
    #[account(
        mut,
        seeds = [INTENT_SEED, intent.owner.as_ref(), &intent.nonce.to_le_bytes()],
        bump = intent.bump,
        has_one = owner @ EmbrError::NotOwner,
        has_one = rent_payer @ EmbrError::BadAccount,
        close = rent_payer,
    )]
    pub intent: Box<Account<'info, Intent>>,
    /// CHECK: refund target, equals intent.rent_payer (has_one above).
    #[account(mut)]
    pub rent_payer: UncheckedAccount<'info>,
    #[account(seeds = [EXEC_SEED], bump = exec.bump)]
    pub exec: Box<Account<'info, Exec>>,
    #[account(mut, seeds = [EXEC_USD_SEED], bump = exec.exec_usd_bump)]
    pub exec_usd: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = exec_usd.mint, token::authority = owner)]
    pub owner_usd: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_cancel_intent(ctx: Context<CancelIntent>) -> Result<()> {
    let a = &ctx.accounts;
    let refund = a.intent.escrow;
    let bump = [a.exec.bump];
    transfer_tokens(
        &a.token_program.to_account_info(),
        &a.exec_usd.to_account_info(),
        &a.owner_usd.to_account_info(),
        &a.exec.to_account_info(),
        &[&exec_signer(&bump)],
        refund,
    )?;
    emit!(IntentCancelled { intent: a.intent.key(), owner: a.intent.owner, series: a.intent.series, refund });
    Ok(())
}

#[derive(Accounts)]
pub struct ExpireIntent<'info> {
    #[account(
        mut,
        seeds = [INTENT_SEED, intent.owner.as_ref(), &intent.nonce.to_le_bytes()],
        bump = intent.bump,
        has_one = rent_payer @ EmbrError::BadAccount,
        close = rent_payer,
    )]
    pub intent: Box<Account<'info, Intent>>,
    /// CHECK: refund target, equals intent.rent_payer (has_one above).
    #[account(mut)]
    pub rent_payer: UncheckedAccount<'info>,
    #[account(seeds = [EXEC_SEED], bump = exec.bump)]
    pub exec: Box<Account<'info, Exec>>,
    #[account(mut, seeds = [EXEC_USD_SEED], bump = exec.exec_usd_bump)]
    pub exec_usd: Box<Account<'info, TokenAccount>>,
    /// The intent owner's tUSD account.
    #[account(mut, token::mint = exec_usd.mint, token::authority = intent.owner)]
    pub owner_usd: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_expire_intent(ctx: Context<ExpireIntent>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let a = &ctx.accounts;
    require!(now >= a.intent.expiry, EmbrError::IntentNotExpired);
    let refund = a.intent.escrow;
    let bump = [a.exec.bump];
    transfer_tokens(
        &a.token_program.to_account_info(),
        &a.exec_usd.to_account_info(),
        &a.owner_usd.to_account_info(),
        &a.exec.to_account_info(),
        &[&exec_signer(&bump)],
        refund,
    )?;
    emit!(IntentExpired { intent: a.intent.key(), owner: a.intent.owner, series: a.intent.series, refund });
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// execute_intent
// ---------------------------------------------------------------------------------------------

#[derive(Accounts)]
pub struct ExecuteIntent<'info> {
    /// Anyone. Pays the rent of a daily Position and becomes its rent_payer.
    #[account(mut)]
    pub executor: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(address = series.gpu_index @ EmbrError::BadAccount)]
    pub gpu_index: AccountLoader<'info, GpuIndex>,
    #[account(
        mut,
        seeds = [SERIES_SEED, series.gpu_index.as_ref(), &series.month.to_le_bytes()],
        bump = series.bump,
    )]
    pub series: Box<Account<'info, Series>>,
    #[account(
        mut,
        seeds = [INTENT_SEED, intent.owner.as_ref(), &intent.nonce.to_le_bytes()],
        bump = intent.bump,
        has_one = series @ EmbrError::BadAccount,
        has_one = owner @ EmbrError::BadAccount,
        constraint = intent.rent_payer == intent_rent_payer.key() @ EmbrError::BadAccount,
        close = intent_rent_payer,
    )]
    pub intent: Box<Account<'info, Intent>>,
    /// CHECK: equals intent.rent_payer; receives the Intent rent.
    #[account(mut)]
    pub intent_rent_payer: UncheckedAccount<'info>,
    /// CHECK: equals intent.owner (has_one above).
    pub owner: UncheckedAccount<'info>,
    #[account(mut, constraint = side_mint.key() == series.mint_for(intent.side) @ EmbrError::BadMint)]
    pub side_mint: Box<Account<'info, Mint>>,
    /// Owner's token account for the side mint (delivery when not daily).
    #[account(mut, token::mint = side_mint, token::authority = owner)]
    pub owner_tok: Box<Account<'info, TokenAccount>>,
    /// Owner's tUSD account (escrow refund, and paid_now when daily).
    #[account(mut, token::mint = exec_usd.mint, token::authority = owner)]
    pub owner_usd: Box<Account<'info, TokenAccount>>,
    /// CHECK: `["pos", series, owner, intent.position_nonce]`; created in the handler when daily.
    #[account(mut)]
    pub position: UncheckedAccount<'info>,
    #[account(mut, seeds = [VAULT_SEED, series.key().as_ref()], bump = series.vault_bump)]
    pub vault: Box<Account<'info, TokenAccount>>,
    #[account(seeds = [EXEC_SEED], bump = exec.bump)]
    pub exec: Box<Account<'info, Exec>>,
    #[account(mut, seeds = [EXEC_USD_SEED], bump = exec.exec_usd_bump)]
    pub exec_usd: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [EXEC_TOK_SEED, side_mint.key().as_ref()], bump = series.exec_tok_bump(intent.side))]
    pub exec_tok: Box<Account<'info, TokenAccount>>,
    /// CHECK: Phoenix program (address checked).
    #[account(address = config.phoenix_program @ EmbrError::BadMarket)]
    pub phoenix_program: UncheckedAccount<'info>,
    /// CHECK: Phoenix log authority (address checked).
    #[account(address = PHOENIX_LOG_AUTHORITY @ EmbrError::BadMarket)]
    pub phoenix_log_authority: UncheckedAccount<'info>,
    /// CHECK: Phoenix market of the intent's side (checked against the series in the handler).
    #[account(mut, owner = config.phoenix_program @ EmbrError::BadMarket)]
    pub market: UncheckedAccount<'info>,
    /// CHECK: Phoenix base vault, validated by Phoenix.
    #[account(mut)]
    pub base_vault: UncheckedAccount<'info>,
    /// CHECK: Phoenix quote vault, validated by Phoenix.
    #[account(mut)]
    pub quote_vault: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handle_execute_intent(ctx: Context<ExecuteIntent>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let a = &ctx.accounts;
    let i = &a.intent;
    require!(now < i.expiry, EmbrError::IntentExpired);
    let gpu = a.gpu_index.load()?;
    let newest = gpu.newest().ok_or(EmbrError::FixTooOld)?;
    require!(newest.day >= i.created_day, EmbrError::FixTooOld);
    let triggered = match i.trigger_kind {
        TRIGGER_ABOVE => newest.value >= i.trigger_value,
        _ => newest.value <= i.trigger_value,
    };
    require!(triggered, EmbrError::IntentNotTriggered);
    check_side_market(&a.series, i.side, &a.market.key())?;
    // TODO(phoenix): CPI Phoenix Swap (IOC, trader = Exec PDA, quote = exec_usd, base = exec_tok,
    // limit = max_price, num_base_lots = q / TRADE_LOT, full fill). Measure spent / received
    // from balances (FillIncomplete, PriceAboveMax). Deliver: transfer to owner_tok, or (daily)
    // burn from exec_tok, create Position at `position` (rent from executor), pay paid_now to
    // owner_usd from the vault. Refund escrow - spent to owner_usd. Emit IntentExecuted.
    err!(EmbrError::NotImplemented)
}

// ---------------------------------------------------------------------------------------------
// Agent: create_allowance, update_allowance, agent_trade, request_approval, approve_trade,
// close_approval, revoke_allowance
// ---------------------------------------------------------------------------------------------

#[derive(Accounts)]
#[instruction(agent: Pubkey)]
pub struct CreateAllowance<'info> {
    pub owner: Signer<'info>,
    #[account(mut)]
    pub rent_payer: Signer<'info>,
    #[account(
        init,
        payer = rent_payer,
        space = 8 + AgentAllowance::INIT_SPACE,
        seeds = [AGENT_SEED, owner.key().as_ref(), agent.as_ref()],
        bump,
    )]
    pub allowance: Box<Account<'info, AgentAllowance>>,
    #[account(mut, token::mint = exec_usd.mint, token::authority = owner)]
    pub owner_usd: Box<Account<'info, TokenAccount>>,
    #[account(seeds = [EXEC_SEED], bump = exec.bump)]
    pub exec: Box<Account<'info, Exec>>,
    #[account(mut, seeds = [EXEC_USD_SEED], bump = exec.exec_usd_bump)]
    pub exec_usd: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handle_create_allowance(
    ctx: Context<CreateAllowance>,
    agent: Pubkey,
    budget: u64,
    cap_per_trade: u64,
    trades_per_day: u8,
    end_ts: i64,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    require!(budget > 0 && cap_per_trade > 0, EmbrError::ZeroAmount);
    require!(trades_per_day > 0, EmbrError::BadParams);
    require!(end_ts > now, EmbrError::AllowanceExpired);
    require!(agent != ctx.accounts.owner.key(), EmbrError::BadParams);
    require!(ctx.accounts.owner_usd.amount >= budget, EmbrError::InsufficientFunds);

    let a = &ctx.accounts;
    transfer_tokens(
        &a.token_program.to_account_info(),
        &a.owner_usd.to_account_info(),
        &a.exec_usd.to_account_info(),
        &a.owner.to_account_info(),
        &[],
        budget,
    )?;
    let (owner, rent_payer, key) = (a.owner.key(), a.rent_payer.key(), a.allowance.key());
    let al = &mut ctx.accounts.allowance;
    al.owner = owner;
    al.agent = agent;
    al.rent_payer = rent_payer;
    al.budget = budget;
    al.spent = 0;
    al.escrow = budget;
    al.cap_per_trade = cap_per_trade;
    al.trades_per_day = trades_per_day;
    al.trades_today = 0;
    al.day_start_ts = now - now.rem_euclid(SECS_PER_DAY);
    al.end_ts = end_ts;
    al.created_ts = now;
    al.bump = ctx.bumps.allowance;
    al.reserved = [0; 64];
    emit!(AllowanceCreated { allowance: key, owner, agent, budget, cap_per_trade, trades_per_day, end_ts });
    Ok(())
}

#[derive(Accounts)]
pub struct UpdateAllowance<'info> {
    pub owner: Signer<'info>,
    #[account(
        mut,
        seeds = [AGENT_SEED, owner.key().as_ref(), allowance.agent.as_ref()],
        bump = allowance.bump,
        has_one = owner @ EmbrError::NotOwner,
    )]
    pub allowance: Box<Account<'info, AgentAllowance>>,
    #[account(mut, token::mint = exec_usd.mint, token::authority = owner)]
    pub owner_usd: Box<Account<'info, TokenAccount>>,
    #[account(seeds = [EXEC_SEED], bump = exec.bump)]
    pub exec: Box<Account<'info, Exec>>,
    #[account(mut, seeds = [EXEC_USD_SEED], bump = exec.exec_usd_bump)]
    pub exec_usd: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// Owner changes the caps and end time; `add_budget` (may be 0) escrows more tUSD.
pub fn handle_update_allowance(
    ctx: Context<UpdateAllowance>,
    cap_per_trade: u64,
    trades_per_day: u8,
    end_ts: i64,
    add_budget: u64,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    require!(cap_per_trade > 0, EmbrError::ZeroAmount);
    require!(trades_per_day > 0, EmbrError::BadParams);
    require!(end_ts > now, EmbrError::AllowanceExpired);
    require!(ctx.accounts.owner_usd.amount >= add_budget, EmbrError::InsufficientFunds);

    let a = &ctx.accounts;
    transfer_tokens(
        &a.token_program.to_account_info(),
        &a.owner_usd.to_account_info(),
        &a.exec_usd.to_account_info(),
        &a.owner.to_account_info(),
        &[],
        add_budget,
    )?;
    let key = a.allowance.key();
    let al = &mut ctx.accounts.allowance;
    al.budget = al.budget.checked_add(add_budget).ok_or(EmbrError::MathOverflow)?;
    al.escrow = al.escrow.checked_add(add_budget).ok_or(EmbrError::MathOverflow)?;
    al.cap_per_trade = cap_per_trade;
    al.trades_per_day = trades_per_day;
    al.end_ts = end_ts;
    emit!(AllowanceUpdated {
        allowance: key,
        owner: al.owner,
        agent: al.agent,
        added: add_budget,
        budget: al.budget,
        escrow: al.escrow,
        cap_per_trade,
        trades_per_day,
        end_ts,
    });
    Ok(())
}

#[derive(Accounts)]
#[instruction(side: u8)]
pub struct AgentTradeAccounts<'info> {
    pub agent: Signer<'info>,
    /// Pays the rent of a daily Position and becomes its rent_payer.
    #[account(mut)]
    pub rent_payer: Signer<'info>,
    #[account(
        mut,
        seeds = [AGENT_SEED, allowance.owner.as_ref(), agent.key().as_ref()],
        bump = allowance.bump,
        has_one = agent @ EmbrError::NotOwner,
        has_one = owner @ EmbrError::BadAccount,
    )]
    pub allowance: Box<Account<'info, AgentAllowance>>,
    /// CHECK: equals allowance.owner (has_one above). Tokens or the Position go to the owner.
    pub owner: UncheckedAccount<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(address = series.gpu_index @ EmbrError::BadAccount)]
    pub gpu_index: AccountLoader<'info, GpuIndex>,
    #[account(
        mut,
        seeds = [SERIES_SEED, series.gpu_index.as_ref(), &series.month.to_le_bytes()],
        bump = series.bump,
    )]
    pub series: Box<Account<'info, Series>>,
    #[account(mut, constraint = side_mint.key() == series.mint_for(side) @ EmbrError::BadMint)]
    pub side_mint: Box<Account<'info, Mint>>,
    #[account(mut, token::mint = side_mint, token::authority = owner)]
    pub owner_tok: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = exec_usd.mint, token::authority = owner)]
    pub owner_usd: Box<Account<'info, TokenAccount>>,
    /// CHECK: `["pos", series, owner, nonce]`; created in the handler when daily.
    #[account(mut)]
    pub position: UncheckedAccount<'info>,
    #[account(mut, seeds = [VAULT_SEED, series.key().as_ref()], bump = series.vault_bump)]
    pub vault: Box<Account<'info, TokenAccount>>,
    #[account(seeds = [EXEC_SEED], bump = exec.bump)]
    pub exec: Box<Account<'info, Exec>>,
    #[account(mut, seeds = [EXEC_USD_SEED], bump = exec.exec_usd_bump)]
    pub exec_usd: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [EXEC_TOK_SEED, side_mint.key().as_ref()], bump = series.exec_tok_bump(side))]
    pub exec_tok: Box<Account<'info, TokenAccount>>,
    /// CHECK: Phoenix program (address checked).
    #[account(address = config.phoenix_program @ EmbrError::BadMarket)]
    pub phoenix_program: UncheckedAccount<'info>,
    /// CHECK: Phoenix log authority (address checked).
    #[account(address = PHOENIX_LOG_AUTHORITY @ EmbrError::BadMarket)]
    pub phoenix_log_authority: UncheckedAccount<'info>,
    /// CHECK: Phoenix market of the traded side (checked against the series in the handler).
    #[account(mut, owner = config.phoenix_program @ EmbrError::BadMarket)]
    pub market: UncheckedAccount<'info>,
    /// CHECK: Phoenix base vault, validated by Phoenix.
    #[account(mut)]
    pub base_vault: UncheckedAccount<'info>,
    /// CHECK: Phoenix quote vault, validated by Phoenix.
    #[account(mut)]
    pub quote_vault: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Rolls the UTC-day trade counter.
fn roll_day(al: &mut AgentAllowance, now: i64) {
    if now >= al.day_start_ts + SECS_PER_DAY {
        al.day_start_ts = now - now.rem_euclid(SECS_PER_DAY);
        al.trades_today = 0;
    }
}

/// Revoked allowances are closed, so a live allowance only needs to be inside its end time.
fn check_allowance_live(al: &AgentAllowance, now: i64) -> Result<()> {
    require!(now < al.end_ts, EmbrError::AllowanceExpired);
    Ok(())
}

pub fn handle_agent_trade(
    ctx: Context<AgentTradeAccounts>,
    side: u8,
    q: u64,
    max_price: u32,
    daily: bool,
    nonce: u64,
) -> Result<()> {
    let _ = (daily, nonce);
    let now = Clock::get()?.unix_timestamp;
    let cost = check_trade(&ctx.accounts.series, side, q, max_price)?;
    check_side_market(&ctx.accounts.series, side, &ctx.accounts.market.key())?;
    let al = &mut ctx.accounts.allowance;
    check_allowance_live(al, now)?;
    roll_day(al, now);
    require!(al.trades_today < al.trades_per_day, EmbrError::TradesPerDayExceeded);
    require!(cost <= al.cap_per_trade, EmbrError::CapExceeded);
    require!(cost <= al.escrow, EmbrError::EscrowShort);
    // TODO(phoenix): same Phoenix CPI path as execute_intent, paid from the allowance escrow;
    // tokens or Position (seeds nonce) go to the owner; spent += cost, escrow -= cost,
    // trades_today += 1; emit AgentTrade.
    err!(EmbrError::NotImplemented)
}

#[derive(Accounts)]
#[instruction(nonce: u64)]
pub struct RequestApproval<'info> {
    pub agent: Signer<'info>,
    #[account(mut)]
    pub rent_payer: Signer<'info>,
    #[account(
        seeds = [AGENT_SEED, allowance.owner.as_ref(), agent.key().as_ref()],
        bump = allowance.bump,
        has_one = agent @ EmbrError::NotOwner,
    )]
    pub allowance: Box<Account<'info, AgentAllowance>>,
    #[account(seeds = [SERIES_SEED, series.gpu_index.as_ref(), &series.month.to_le_bytes()], bump = series.bump)]
    pub series: Box<Account<'info, Series>>,
    #[account(
        init,
        payer = rent_payer,
        space = 8 + Approval::INIT_SPACE,
        seeds = [APPROVAL_SEED, allowance.key().as_ref(), &nonce.to_le_bytes()],
        bump,
    )]
    pub approval: Box<Account<'info, Approval>>,
    pub system_program: Program<'info, System>,
}

pub fn handle_request_approval(
    ctx: Context<RequestApproval>,
    nonce: u64,
    side: u8,
    q: u64,
    max_price: u32,
    daily: bool,
    expires_ts: i64,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let cost = check_trade(&ctx.accounts.series, side, q, max_price)?;
    let al = &ctx.accounts.allowance;
    check_allowance_live(al, now)?;
    require!(expires_ts > now, EmbrError::ApprovalExpired);
    require!(cost <= al.escrow, EmbrError::EscrowShort);

    let (allowance, owner, agent) = (al.key(), al.owner, al.agent);
    let (series, rent_payer, key) =
        (ctx.accounts.series.key(), ctx.accounts.rent_payer.key(), ctx.accounts.approval.key());
    let ap = &mut ctx.accounts.approval;
    ap.allowance = allowance;
    ap.series = series;
    ap.rent_payer = rent_payer;
    ap.nonce = nonce;
    ap.side = side;
    ap.q = q;
    ap.max_price = max_price;
    ap.daily = daily;
    ap.expires_ts = expires_ts;
    ap.bump = ctx.bumps.approval;
    ap.reserved = [0; 64];
    emit!(ApprovalRequested {
        approval: key,
        allowance,
        owner,
        agent,
        series,
        side,
        q,
        max_price,
        daily,
        expires_ts,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct ApproveTrade<'info> {
    pub owner: Signer<'info>,
    /// Pays the rent of a daily Position and becomes its rent_payer.
    #[account(mut)]
    pub rent_payer: Signer<'info>,
    #[account(
        mut,
        seeds = [AGENT_SEED, owner.key().as_ref(), allowance.agent.as_ref()],
        bump = allowance.bump,
        has_one = owner @ EmbrError::NotOwner,
    )]
    pub allowance: Box<Account<'info, AgentAllowance>>,
    #[account(
        mut,
        seeds = [APPROVAL_SEED, allowance.key().as_ref(), &approval.nonce.to_le_bytes()],
        bump = approval.bump,
        has_one = allowance @ EmbrError::BadAccount,
        has_one = series @ EmbrError::BadAccount,
        constraint = approval.rent_payer == approval_rent_payer.key() @ EmbrError::BadAccount,
        close = approval_rent_payer,
    )]
    pub approval: Box<Account<'info, Approval>>,
    /// CHECK: equals approval.rent_payer; receives the Approval rent.
    #[account(mut)]
    pub approval_rent_payer: UncheckedAccount<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(address = series.gpu_index @ EmbrError::BadAccount)]
    pub gpu_index: AccountLoader<'info, GpuIndex>,
    #[account(
        mut,
        seeds = [SERIES_SEED, series.gpu_index.as_ref(), &series.month.to_le_bytes()],
        bump = series.bump,
    )]
    pub series: Box<Account<'info, Series>>,
    #[account(mut, constraint = side_mint.key() == series.mint_for(approval.side) @ EmbrError::BadMint)]
    pub side_mint: Box<Account<'info, Mint>>,
    #[account(mut, token::mint = side_mint, token::authority = owner)]
    pub owner_tok: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = exec_usd.mint, token::authority = owner)]
    pub owner_usd: Box<Account<'info, TokenAccount>>,
    /// CHECK: `["pos", series, owner, approval.nonce]`; created in the handler when daily.
    #[account(mut)]
    pub position: UncheckedAccount<'info>,
    #[account(mut, seeds = [VAULT_SEED, series.key().as_ref()], bump = series.vault_bump)]
    pub vault: Box<Account<'info, TokenAccount>>,
    #[account(seeds = [EXEC_SEED], bump = exec.bump)]
    pub exec: Box<Account<'info, Exec>>,
    #[account(mut, seeds = [EXEC_USD_SEED], bump = exec.exec_usd_bump)]
    pub exec_usd: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [EXEC_TOK_SEED, side_mint.key().as_ref()], bump = series.exec_tok_bump(approval.side))]
    pub exec_tok: Box<Account<'info, TokenAccount>>,
    /// CHECK: Phoenix program (address checked).
    #[account(address = config.phoenix_program @ EmbrError::BadMarket)]
    pub phoenix_program: UncheckedAccount<'info>,
    /// CHECK: Phoenix log authority (address checked).
    #[account(address = PHOENIX_LOG_AUTHORITY @ EmbrError::BadMarket)]
    pub phoenix_log_authority: UncheckedAccount<'info>,
    /// CHECK: Phoenix market of the traded side (checked against the series in the handler).
    #[account(mut, owner = config.phoenix_program @ EmbrError::BadMarket)]
    pub market: UncheckedAccount<'info>,
    /// CHECK: Phoenix base vault, validated by Phoenix.
    #[account(mut)]
    pub base_vault: UncheckedAccount<'info>,
    /// CHECK: Phoenix quote vault, validated by Phoenix.
    #[account(mut)]
    pub quote_vault: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handle_approve_trade(ctx: Context<ApproveTrade>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    // An Approval exists only while pending: execution closes it (no replay).
    let ap = &ctx.accounts.approval;
    require!(now < ap.expires_ts, EmbrError::ApprovalExpired);
    let cost = check_trade(&ctx.accounts.series, ap.side, ap.q, ap.max_price)?;
    check_side_market(&ctx.accounts.series, ap.side, &ctx.accounts.market.key())?;
    let al = &ctx.accounts.allowance;
    check_allowance_live(al, now)?;
    // Outside the per-trade cap and daily count, but within escrow.
    require!(cost <= al.escrow, EmbrError::EscrowShort);
    // TODO(phoenix): same Phoenix CPI path as execute_intent; tokens or Position (seeds
    // approval.nonce) go to the owner; spent += cost, escrow -= cost; emit ApprovalExecuted.
    err!(EmbrError::NotImplemented)
}

#[derive(Accounts)]
pub struct CloseApproval<'info> {
    #[account(
        mut,
        seeds = [APPROVAL_SEED, approval.allowance.as_ref(), &approval.nonce.to_le_bytes()],
        bump = approval.bump,
        has_one = rent_payer @ EmbrError::BadAccount,
        close = rent_payer,
    )]
    pub approval: Box<Account<'info, Approval>>,
    /// CHECK: refund target, equals approval.rent_payer (has_one above).
    #[account(mut)]
    pub rent_payer: UncheckedAccount<'info>,
}

/// Anyone, once the approval has expired: closes it and refunds its rent to its rent_payer.
pub fn handle_close_approval(ctx: Context<CloseApproval>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let ap = &ctx.accounts.approval;
    require!(now >= ap.expires_ts, EmbrError::ApprovalNotExpired);
    emit!(ApprovalClosed { approval: ap.key(), allowance: ap.allowance });
    Ok(())
}

#[derive(Accounts)]
pub struct RevokeAllowance<'info> {
    pub owner: Signer<'info>,
    #[account(
        mut,
        seeds = [AGENT_SEED, owner.key().as_ref(), allowance.agent.as_ref()],
        bump = allowance.bump,
        has_one = owner @ EmbrError::NotOwner,
        has_one = rent_payer @ EmbrError::BadAccount,
        close = rent_payer,
    )]
    pub allowance: Box<Account<'info, AgentAllowance>>,
    /// CHECK: refund target, equals allowance.rent_payer (has_one above).
    #[account(mut)]
    pub rent_payer: UncheckedAccount<'info>,
    #[account(seeds = [EXEC_SEED], bump = exec.bump)]
    pub exec: Box<Account<'info, Exec>>,
    #[account(mut, seeds = [EXEC_USD_SEED], bump = exec.exec_usd_bump)]
    pub exec_usd: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = exec_usd.mint, token::authority = owner)]
    pub owner_usd: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_revoke_allowance(ctx: Context<RevokeAllowance>) -> Result<()> {
    let a = &ctx.accounts;
    let refund = a.allowance.escrow;
    let bump = [a.exec.bump];
    transfer_tokens(
        &a.token_program.to_account_info(),
        &a.exec_usd.to_account_info(),
        &a.owner_usd.to_account_info(),
        &a.exec.to_account_info(),
        &[&exec_signer(&bump)],
        refund,
    )?;
    emit!(AllowanceRevoked { allowance: a.allowance.key(), owner: a.owner.key(), agent: a.allowance.agent, refund });
    Ok(())
}
