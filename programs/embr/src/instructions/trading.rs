//! Trading through Phoenix: intents ("If..." triggers), AI agent allowances and approvals.
//!
//! Escrow for intents and allowances lives in `exec_usd` (owned by the Exec PDA), accounted
//! per Intent / AgentAllowance. The three trade paths (execute_intent, agent_trade,
//! approve_trade) share one routine (`buy_and_deliver`): a Phoenix `Swap` CPI with the Exec PDA
//! as trader (IOC bid, limit = max_price, full fill required) on the series' own market for the
//! side, then the bought tokens go to the OWNER (token transfer, or burned into a daily
//! Position). Spent and received are measured from the reloaded token balances, never taken
//! from Phoenix's word, and every spend is bounded by the authorizing Intent / AgentAllowance /
//! Approval (docs/PHOENIX.md section 5, "Production requirements").
use anchor_lang::{
    prelude::*,
    solana_program::{
        instruction::{AccountMeta, Instruction},
        program::invoke_signed,
    },
    system_program,
};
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

/// Terms of a buy routed through Phoenix (side, amount, price); returns its spend bound
/// ceil(max_price * q / U). Whether the month is still open is checked after a sync: in
/// `buy_and_deliver` for the three trade paths, `is_final_after_sync` at create_intent.
fn check_trade(side: u8, q: u64, max_price: u32) -> Result<u64> {
    check_side(side)?;
    check_trade_q(q)?;
    check_price(max_price)?;
    escrow_for(max_price, q)
}

/// A daily trade opens its Position at `["pos", series, owner, nonce]`; the nonce must sit in
/// the space of whoever chose it (constants: AGENT_TRADE_NONCES, APPROVAL_NONCES), so an agent
/// can never take the address an owner's intent will need. Non-daily trades open nothing.
fn check_position_nonce(daily: bool, nonce: u64, space: u64) -> Result<()> {
    require!(!daily || nonce_space(nonce) == space, EmbrError::BadParams);
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Phoenix Swap CPI (docs/PHOENIX.md sections 3 to 5)
// ---------------------------------------------------------------------------------------------

/// Phoenix instruction tag and enum codes for the Swap CPI.
mod phx {
    pub const IX_SWAP: u8 = 0;
    pub const PACKET_IOC: u8 = 2;
    pub const SIDE_BID: u8 = 0;
}

/// Phoenix `Swap` data: an ImmediateOrCancel bid that must fill `num_base_lots` in full at no
/// more than `price_in_ticks`, paid from the trader's wallet (65 bytes, docs/PHOENIX.md 4).
fn ioc_buy_data(price_in_ticks: u64, num_base_lots: u64) -> Vec<u8> {
    let mut d = Vec::with_capacity(65);
    d.extend_from_slice(&[phx::IX_SWAP, phx::PACKET_IOC, phx::SIDE_BID, 1]); // price Some
    d.extend_from_slice(&price_in_ticks.to_le_bytes());
    d.extend_from_slice(&num_base_lots.to_le_bytes()); // num_base_lots
    d.extend_from_slice(&0u64.to_le_bytes()); // num_quote_lots
    d.extend_from_slice(&num_base_lots.to_le_bytes()); // min_base_lots_to_fill = full fill
    d.extend_from_slice(&0u64.to_le_bytes()); // min_quote_lots_to_fill
    d.extend_from_slice(&[0, 0]); // self trade Abort, match_limit None
    d.extend_from_slice(&0u128.to_le_bytes()); // client_order_id
    d.extend_from_slice(&[0, 0, 0]); // use_only_deposited_funds false, no slot / time expiry
    d
}

/// Everything one Phoenix buy plus delivery needs. Built by `trade_accounts!` from any of the
/// three trade account structs (they share field names).
struct TradeCtx<'a, 'info> {
    usd_mint: Pubkey,
    gpu_index: &'a AccountLoader<'info, GpuIndex>,
    series: &'a mut Account<'info, Series>,
    side_mint: AccountInfo<'info>,
    owner: Pubkey,
    owner_tok: AccountInfo<'info>,
    owner_usd: AccountInfo<'info>,
    position: AccountInfo<'info>,
    /// Pays the rent of a daily Position and becomes its rent_payer.
    payer: AccountInfo<'info>,
    vault: AccountInfo<'info>,
    exec: AccountInfo<'info>,
    exec_bump: u8,
    exec_usd: &'a mut Account<'info, TokenAccount>,
    exec_tok: &'a mut Account<'info, TokenAccount>,
    phoenix_program: AccountInfo<'info>,
    log_authority: AccountInfo<'info>,
    market: AccountInfo<'info>,
    base_vault: AccountInfo<'info>,
    quote_vault: AccountInfo<'info>,
    token_program: AccountInfo<'info>,
    system_program: AccountInfo<'info>,
}

macro_rules! trade_accounts {
    ($a:expr, $owner:expr, $payer:expr) => {
        TradeCtx {
            usd_mint: $a.config.usd_mint,
            gpu_index: &$a.gpu_index,
            series: &mut *$a.series,
            side_mint: $a.side_mint.to_account_info(),
            owner: $owner,
            owner_tok: $a.owner_tok.to_account_info(),
            owner_usd: $a.owner_usd.to_account_info(),
            position: $a.position.to_account_info(),
            payer: $payer,
            vault: $a.vault.to_account_info(),
            exec: $a.exec.to_account_info(),
            exec_bump: $a.exec.bump,
            exec_usd: &mut *$a.exec_usd,
            exec_tok: &mut *$a.exec_tok,
            phoenix_program: $a.phoenix_program.to_account_info(),
            log_authority: $a.phoenix_log_authority.to_account_info(),
            market: $a.market.to_account_info(),
            base_vault: $a.base_vault.to_account_info(),
            quote_vault: $a.quote_vault.to_account_info(),
            token_program: $a.token_program.to_account_info(),
            system_program: $a.system_program.to_account_info(),
        }
    };
}

/// Result of one trade: tUSD that left exec_usd and the Position opened (default if none).
struct Filled {
    spent: u64,
    position: Pubkey,
}

/// Syncs the series and requires the month to still be open, then buys exactly `q` of `side`
/// on the series' Phoenix market at no more than `max_price` and for no more than `max_spend`
/// tUSD out of exec_usd, then delivers to the owner: the tokens themselves, or (daily) a
/// Position opened with the bought tokens burned. The caller has already checked the
/// authorization (intent, allowance or approval) that `max_spend` comes from.
#[allow(clippy::too_many_arguments)]
fn buy_and_deliver(
    t: &mut TradeCtx,
    side: u8,
    q: u64,
    max_price: u32,
    max_spend: u64,
    daily: bool,
    position_nonce: u64,
    now: i64,
) -> Result<Filled> {
    // The month must be open as of now, for every path and both deliveries: sync first.
    let series_key = t.series.key();
    sync_series(t.series, series_key, &*t.gpu_index.load()?, now, SYNC_ALL)?;
    require!(!t.series.is_final(), EmbrError::MonthFinal);

    // Pins: the series market for the side, the header's mints and vaults. The Phoenix program
    // is pinned by the account constraint (config.phoenix_program == PHOENIX_PROGRAM_ID since
    // initialize). Phoenix itself re-checks the vault PDAs and the trader's token accounts.
    check_side_market(t.series, side, &t.market.key())?;
    let base_mint = t.series.mint_for(side);
    require_keys_eq!(t.side_mint.key(), base_mint, EmbrError::BadMint);
    phoenix::check_market(&t.market, &base_mint, &t.usd_mint, Some((&t.base_vault.key(), &t.quote_vault.key())))?;

    // ---- the swap ----
    let tok_before = t.exec_tok.amount;
    let usd_before = t.exec_usd.amount;
    let ix = Instruction {
        program_id: PHOENIX_PROGRAM_ID,
        accounts: vec![
            AccountMeta::new_readonly(PHOENIX_PROGRAM_ID, false),
            AccountMeta::new_readonly(PHOENIX_LOG_AUTHORITY, false),
            AccountMeta::new(t.market.key(), false),
            AccountMeta::new_readonly(t.exec.key(), true),
            AccountMeta::new(t.exec_tok.key(), false),
            AccountMeta::new(t.exec_usd.key(), false),
            AccountMeta::new(t.base_vault.key(), false),
            AccountMeta::new(t.quote_vault.key(), false),
            AccountMeta::new_readonly(t.token_program.key(), false),
        ],
        data: ioc_buy_data(max_price as u64 / TICK as u64, q / TRADE_LOT),
    };
    let bump = [t.exec_bump];
    invoke_signed(
        &ix,
        &[
            t.phoenix_program.clone(),
            t.log_authority.clone(),
            t.market.clone(),
            t.exec.clone(),
            t.exec_tok.to_account_info(),
            t.exec_usd.to_account_info(),
            t.base_vault.clone(),
            t.quote_vault.clone(),
            t.token_program.clone(),
        ],
        &[&exec_signer(&bump)],
    )?;
    t.exec_tok.reload()?;
    t.exec_usd.reload()?;
    let received = t.exec_tok.amount.checked_sub(tok_before).ok_or(EmbrError::FillIncomplete)?;
    let spent = usd_before.checked_sub(t.exec_usd.amount).ok_or(EmbrError::FillIncomplete)?;
    require!(received == q, EmbrError::FillIncomplete);
    require!(spent <= max_spend, EmbrError::PriceAboveMax);

    // ---- delivery to the owner ----
    let tp = t.token_program.clone();
    if !daily {
        transfer_tokens(&tp, &t.exec_tok.to_account_info(), &t.owner_tok, &t.exec, &[&exec_signer(&bump)], q)?;
        return Ok(Filled { spent, position: Pubkey::default() });
    }
    let position = open_position(t, side, q, position_nonce)?;
    Ok(Filled { spent, position })
}

/// Daily delivery on a series `buy_and_deliver` just synced: burn the bought tokens from
/// exec_tok and open the owner's Position at `["pos", series, owner, nonce]` exactly like
/// stream_out (payee = owner, paid_now to the owner's tUSD account, rent from `payer`).
fn open_position(t: &mut TradeCtx, side: u8, q: u64, nonce: u64) -> Result<Pubkey> {
    let series_key = t.series.key();
    let tp = t.token_program.clone();
    let bump = [t.exec_bump];
    burn_tokens(&tp, &t.side_mint, &t.exec_tok.to_account_info(), &t.exec, &[&exec_signer(&bump)], q)?;
    let paid_now = t.series.owed(side, q)?;
    {
        let month = t.series.month.to_le_bytes();
        let sbump = [t.series.bump];
        let gpu = t.series.gpu_index;
        let seeds: [&[u8]; 4] = [SERIES_SEED, gpu.as_ref(), month.as_ref(), sbump.as_ref()];
        transfer_tokens(&tp, &t.vault, &t.owner_usd, &t.series.to_account_info(), &[&seeds], paid_now)?;
    }

    // Create the Position account (PDA of this program), tolerating a pre-funded address.
    let nonce_le = nonce.to_le_bytes();
    let (expected, pbump) =
        Pubkey::find_program_address(&[POSITION_SEED, series_key.as_ref(), t.owner.as_ref(), &nonce_le], &crate::ID);
    require_keys_eq!(t.position.key(), expected, EmbrError::BadAccount);
    let pbump_arr = [pbump];
    let pseeds: [&[u8]; 5] = [POSITION_SEED, series_key.as_ref(), t.owner.as_ref(), &nonce_le, &pbump_arr];
    let space = 8 + Position::INIT_SPACE;
    create_pda(&t.payer, &t.position, &t.system_program, space, &pseeds)?;

    let s = &mut *t.series;
    let id = s.next_position_id;
    s.next_position_id += 1;
    s.ledger = s.ledger.checked_sub(paid_now).ok_or(EmbrError::MathOverflow)?;
    if side == SIDE_LONG {
        s.long_in_positions = s.long_in_positions.checked_add(q).ok_or(EmbrError::MathOverflow)?;
    } else {
        s.short_in_positions = s.short_in_positions.checked_add(q).ok_or(EmbrError::MathOverflow)?;
    }
    let p = Position {
        series: series_key,
        owner: t.owner,
        payee: t.owner,
        rent_payer: t.payer.key(),
        id,
        nonce,
        side,
        daily: true,
        closed: false,
        opened_k: s.k,
        q,
        paid: paid_now,
        bump: pbump,
        reserved: [0; 64],
    };
    {
        let mut data = t.position.try_borrow_mut_data()?;
        let mut w: &mut [u8] = &mut data;
        p.try_serialize(&mut w)?;
    }
    emit!(PositionOpened {
        series: series_key,
        position: expected,
        owner: t.owner,
        payee: t.owner,
        side,
        q,
        paid_now,
    });
    Ok(expected)
}

/// System-program creation of a PDA owned by this program, like Anchor's `init`: works when the
/// address was already sent lamports (transfer the shortfall, allocate, assign).
fn create_pda<'info>(
    payer: &AccountInfo<'info>,
    target: &AccountInfo<'info>,
    system: &AccountInfo<'info>,
    space: usize,
    seeds: &[&[u8]],
) -> Result<()> {
    require_keys_eq!(*target.owner, system_program::ID, EmbrError::BadAccount);
    require!(target.data_is_empty(), EmbrError::BadAccount);
    let rent = Rent::get()?.minimum_balance(space);
    let have = target.lamports();
    let sp = system.key();
    if have == 0 {
        return system_program::create_account(
            CpiContext::new_with_signer(
                sp,
                system_program::CreateAccount { from: payer.clone(), to: target.clone() },
                &[seeds],
            ),
            rent,
            space as u64,
            &crate::ID,
        );
    }
    if rent > have {
        system_program::transfer(
            CpiContext::new(sp, system_program::Transfer { from: payer.clone(), to: target.clone() }),
            rent - have,
        )?;
    }
    system_program::allocate(
        CpiContext::new_with_signer(sp, system_program::Allocate { account_to_allocate: target.clone() }, &[seeds]),
        space as u64,
    )?;
    system_program::assign(
        CpiContext::new_with_signer(sp, system_program::Assign { account_to_assign: target.clone() }, &[seeds]),
        &crate::ID,
    )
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
    let escrow = check_trade(side, q, max_price)?;
    require!(
        !is_final_after_sync(&ctx.accounts.series, &*ctx.accounts.gpu_index.load()?, now)?,
        EmbrError::MonthFinal
    );
    // The owner's space: top bit clear, so no agent nonce can ever match it.
    require!(!daily || position_nonce & AGENT_NONCE_BIT == 0, EmbrError::BadParams);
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
    let a = &mut *ctx.accounts;
    let i = &a.intent;
    require!(now < i.expiry, EmbrError::IntentExpired);
    // The trigger reads the newest fix, which must be a later day than the one the intent was
    // created on (created_day = next_day at creation), so an intent never fires on a fix that
    // was already known when it was placed.
    let (fix_day, fix_value) = {
        let gpu = a.gpu_index.load()?;
        let newest = gpu.newest().ok_or(EmbrError::FixTooOld)?;
        require!(newest.day >= i.created_day, EmbrError::FixTooOld);
        let triggered = match i.trigger_kind {
            TRIGGER_ABOVE => newest.value >= i.trigger_value,
            _ => newest.value <= i.trigger_value,
        };
        require!(triggered, EmbrError::IntentNotTriggered);
        (newest.day, newest.value)
    };
    let (side, q, max_price, daily, pos_nonce, escrow, owner) =
        (i.side, i.q, i.max_price, i.daily, i.position_nonce, i.escrow, i.owner);
    // Re-derive the bound from the intent's own terms: never spend more than its escrow.
    let bound = escrow_for(max_price, q)?.min(escrow);

    let payer = a.executor.to_account_info();
    let filled = {
        let mut t = trade_accounts!(a, owner, payer);
        buy_and_deliver(&mut t, side, q, max_price, bound, daily, pos_nonce, now)?
    };

    // Refund the unspent escrow; the Intent itself is closed to its rent_payer on exit.
    let refund = escrow - filled.spent;
    let bump = [a.exec.bump];
    transfer_tokens(
        &a.token_program.to_account_info(),
        &a.exec_usd.to_account_info(),
        &a.owner_usd.to_account_info(),
        &a.exec.to_account_info(),
        &[&exec_signer(&bump)],
        refund,
    )?;
    a.intent.escrow = 0;
    emit!(IntentExecuted {
        intent: a.intent.key(),
        owner,
        series: a.series.key(),
        executor: a.executor.key(),
        side,
        daily,
        position: filled.position,
        fix_day,
        fix_value,
        spent: filled.spent,
        q,
        refund,
    });
    Ok(())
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
    let now = Clock::get()?.unix_timestamp;
    let cost = check_trade(side, q, max_price)?;
    check_position_nonce(daily, nonce, AGENT_TRADE_NONCES)?;
    let a = &mut *ctx.accounts;
    {
        let al = &mut a.allowance;
        check_allowance_live(al, now)?;
        roll_day(al, now);
        require!(al.trades_today < al.trades_per_day, EmbrError::TradesPerDayExceeded);
        require!(cost <= al.cap_per_trade, EmbrError::CapExceeded);
        require!(cost <= al.escrow, EmbrError::EscrowShort);
    }
    let owner = a.allowance.owner;
    let payer = a.rent_payer.to_account_info();
    let filled = {
        let mut t = trade_accounts!(a, owner, payer);
        buy_and_deliver(&mut t, side, q, max_price, cost, daily, nonce, now)?
    };

    // Debit what actually left exec_usd; the unspent part of `cost` stays in the escrow.
    let al = &mut a.allowance;
    al.spent = al.spent.checked_add(filled.spent).ok_or(EmbrError::MathOverflow)?;
    al.escrow = al.escrow.checked_sub(filled.spent).ok_or(EmbrError::EscrowShort)?;
    al.trades_today += 1;
    emit!(AgentTrade {
        allowance: al.key(),
        owner,
        agent: al.agent,
        series: a.series.key(),
        side,
        q,
        spent: filled.spent,
        daily,
        position: filled.position,
    });
    Ok(())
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
    let cost = check_trade(side, q, max_price)?;
    check_position_nonce(daily, nonce, APPROVAL_NONCES)?;
    // A stored k == N is final for certain (k never goes back); a month that is final only once
    // synced is refused by approve_trade, which syncs before it trades.
    require!(!ctx.accounts.series.is_final(), EmbrError::MonthFinal);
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
    let cost = check_trade(ap.side, ap.q, ap.max_price)?;
    let al = &ctx.accounts.allowance;
    check_allowance_live(al, now)?;
    // Outside the per-trade cap and daily count, but within escrow.
    require!(cost <= al.escrow, EmbrError::EscrowShort);
    let (side, q, max_price, daily, nonce) = (ap.side, ap.q, ap.max_price, ap.daily, ap.nonce);

    let a = &mut *ctx.accounts;
    let owner = a.owner.key();
    let payer = a.rent_payer.to_account_info();
    let filled = {
        let mut t = trade_accounts!(a, owner, payer);
        buy_and_deliver(&mut t, side, q, max_price, cost, daily, nonce, now)?
    };

    // Debit what actually left exec_usd; the Approval is closed to its rent_payer on exit.
    let al = &mut a.allowance;
    al.spent = al.spent.checked_add(filled.spent).ok_or(EmbrError::MathOverflow)?;
    al.escrow = al.escrow.checked_sub(filled.spent).ok_or(EmbrError::EscrowShort)?;
    emit!(ApprovalExecuted {
        approval: a.approval.key(),
        allowance: al.key(),
        owner,
        series: a.series.key(),
        side,
        q,
        spent: filled.spent,
        daily,
        position: filled.position,
    });
    Ok(())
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
