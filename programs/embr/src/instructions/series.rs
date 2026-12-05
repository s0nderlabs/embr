//! Series: list_series, mint_pair, redeem_pair, stream_out, claim, claim_many, set_payout,
//! unstream, settle, sync, reclaim_position_rent.
use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::{
    constants::*,
    error::{EmbrError, MathResultExt},
    events::*,
    state::*,
    util::*,
};

/// Days `sync` may apply inside another instruction (a month has at most 31).
const SYNC_ALL: u8 = 31;

macro_rules! series_seeds {
    ($s:expr, $month:ident, $bump:ident) => {
        let $month = $s.month.to_le_bytes();
        let $bump = [$s.bump];
    };
}

fn series_signer<'a>(gpu_index: &'a Pubkey, month: &'a [u8; 4], bump: &'a [u8; 1]) -> [&'a [u8]; 4] {
    [SERIES_SEED, gpu_index.as_ref(), month.as_ref(), bump.as_ref()]
}

// ---------------------------------------------------------------------------------------------
// list_series
// ---------------------------------------------------------------------------------------------

#[derive(Accounts)]
#[instruction(month: u32)]
pub struct ListSeries<'info> {
    #[account(mut)]
    pub rent_payer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = usd_mint @ EmbrError::BadMint)]
    pub config: Box<Account<'info, Config>>,
    pub gpu_index: AccountLoader<'info, GpuIndex>,
    #[account(
        init,
        payer = rent_payer,
        space = 8 + Series::INIT_SPACE,
        seeds = [SERIES_SEED, gpu_index.key().as_ref(), &month.to_le_bytes()],
        bump,
    )]
    pub series: Box<Account<'info, Series>>,
    /// Keypair mint, mint authority already set to the Series PDA.
    pub long_mint: Box<Account<'info, Mint>>,
    /// Keypair mint, mint authority already set to the Series PDA.
    pub short_mint: Box<Account<'info, Mint>>,
    pub usd_mint: Box<Account<'info, Mint>>,
    #[account(
        init,
        payer = rent_payer,
        seeds = [VAULT_SEED, series.key().as_ref()],
        bump,
        token::mint = usd_mint,
        token::authority = series,
    )]
    pub vault: Box<Account<'info, TokenAccount>>,
    #[account(seeds = [EXEC_SEED], bump = exec.bump)]
    pub exec: Box<Account<'info, Exec>>,
    /// Exec scratch account for the Long mint (Phoenix base account for intents and agents).
    #[account(
        init,
        payer = rent_payer,
        seeds = [EXEC_TOK_SEED, long_mint.key().as_ref()],
        bump,
        token::mint = long_mint,
        token::authority = exec,
    )]
    pub exec_long_tok: Box<Account<'info, TokenAccount>>,
    /// Exec scratch account for the Short mint.
    #[account(
        init,
        payer = rent_payer,
        seeds = [EXEC_TOK_SEED, short_mint.key().as_ref()],
        bump,
        token::mint = short_mint,
        token::authority = exec,
    )]
    pub exec_short_tok: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handle_list_series(ctx: Context<ListSeries>, month: u32) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let series_key = ctx.accounts.series.key();
    let gpu_key = ctx.accounts.gpu_index.key();
    let g = ctx.accounts.gpu_index.load()?;

    require!(ctx.accounts.long_mint.key() != ctx.accounts.short_mint.key(), EmbrError::BadMint);
    check_fresh_mint(&ctx.accounts.long_mint, &series_key)?;
    check_fresh_mint(&ctx.accounts.short_mint, &series_key)?;

    // Calendar: any date error here means "this month cannot be listed".
    let not_listable = |_| error!(EmbrError::NotListable);
    require!(month >= 1, EmbrError::NotListable);
    let today = g.clock().day_id(now).map_err(not_listable)?;
    let cur_month = embr_math::month_of(today);
    let start_day = embr_math::first_day_of(month).map_err(not_listable)?;
    // Anchors: days A-5..A-1 where A = first_day_of(month - 1).
    let a = embr_math::first_day_of(month - 1).map_err(not_listable)?;
    require!(a >= 5, EmbrError::NotListable);
    let seeded = g.first_day > a - 5;
    // The oldest anchor (A-5) is overwritten once day A-5+RING is written.
    let anchors_in_ring = seeded || g.next_day <= a - 5 + RING as u32;
    let in_window = month == cur_month || month == cur_month + 1;
    // Demo indexes run 144x faster, so they may also list an older month as long as its anchors
    // are still in the ring (never a month after next).
    let demo_ok = g.demo == 1 && month <= cur_month + 1 && anchors_in_ring;
    require!(in_window || demo_ok, EmbrError::NotListable);
    require!(g.first_day <= start_day, EmbrError::IndexStartsAfterMonth);

    let (sum5, x0, grade) = if seeded {
        require!(g.has_first == 1, EmbrError::AnchorsMissing);
        (embr_math::sum5_seeded(g.first_value), g.first_value, BAND_SEEDED)
    } else {
        let mut sum = 0u64;
        let mut stale = false;
        for d in (a - 5)..a {
            let f = g.slot(d);
            require!(d < g.next_day && f.day == d, EmbrError::AnchorsMissing);
            sum += f.value as u64;
            stale |= f.status == FIX_CARRIED;
        }
        (sum, g.slot(a - 1).value, if stale { BAND_STALE } else { BAND_RULE })
    };
    let band = embr_math::band_from_sum5(sum5).embr()?;
    let (floor, cap) = (band.floor, band.cap);

    let start_ts = g.clock().day_start(start_day).embr()?;
    let s = &mut ctx.accounts.series;
    s.gpu_index = gpu_key;
    s.long_mint = ctx.accounts.long_mint.key();
    s.short_mint = ctx.accounts.short_mint.key();
    s.vault = ctx.accounts.vault.key();
    s.long_market = Pubkey::default();
    s.short_market = Pubkey::default();
    s.month = month;
    s.start_day = start_day;
    s.n = embr_math::days_in(month);
    s.start_ts = start_ts;
    s.day_secs = g.day_secs;
    s.floor = floor;
    s.cap = cap;
    s.x0 = x0;
    s.band_grade = grade;
    s.method_hash = g.method_hash;
    s.k = 0;
    s.s = 0;
    s.last_x = x0;
    s.ledger = 0;
    s.next_position_id = 0;
    s.long_in_positions = 0;
    s.short_in_positions = 0;
    s.bump = ctx.bumps.series;
    s.vault_bump = ctx.bumps.vault;
    s.exec_long_tok_bump = ctx.bumps.exec_long_tok;
    s.exec_short_tok_bump = ctx.bumps.exec_short_tok;
    s.reserved = [0; 64];

    emit!(SeriesListed {
        series: series_key,
        gpu: s.gpu_index,
        month,
        floor,
        cap,
        x0,
        band_grade: grade,
        n: s.n,
        start_day,
    });
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// mint_pair / redeem_pair
// ---------------------------------------------------------------------------------------------

#[derive(Accounts)]
pub struct PairAccounts<'info> {
    pub owner: Signer<'info>,
    #[account(
        mut,
        seeds = [SERIES_SEED, series.gpu_index.as_ref(), &series.month.to_le_bytes()],
        bump = series.bump,
    )]
    pub series: Box<Account<'info, Series>>,
    #[account(mut, address = series.long_mint @ EmbrError::BadMint)]
    pub long_mint: Box<Account<'info, Mint>>,
    #[account(mut, address = series.short_mint @ EmbrError::BadMint)]
    pub short_mint: Box<Account<'info, Mint>>,
    #[account(mut, seeds = [VAULT_SEED, series.key().as_ref()], bump = series.vault_bump)]
    pub vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = vault.mint, token::authority = owner)]
    pub owner_usd: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = long_mint, token::authority = owner)]
    pub owner_long: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = short_mint, token::authority = owner)]
    pub owner_short: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_mint_pair(ctx: Context<PairAccounts>, q: u64) -> Result<()> {
    check_q(q)?;
    let a = &ctx.accounts;
    let amount = embr_math::mint_cost(q, a.series.cap).embr()?;
    require!(a.owner_usd.amount >= amount, EmbrError::InsufficientFunds);
    let tp = a.token_program.to_account_info();
    transfer_tokens(&tp, &a.owner_usd.to_account_info(), &a.vault.to_account_info(), &a.owner.to_account_info(), &[], amount)?;
    series_seeds!(a.series, month, bump);
    let signer = series_signer(&a.series.gpu_index, &month, &bump);
    let series_ai = a.series.to_account_info();
    mint_tokens(&tp, &a.long_mint.to_account_info(), &a.owner_long.to_account_info(), &series_ai, &[&signer], q)?;
    mint_tokens(&tp, &a.short_mint.to_account_info(), &a.owner_short.to_account_info(), &series_ai, &[&signer], q)?;

    let series_key = a.series.key();
    let owner = a.owner.key();
    let s = &mut ctx.accounts.series;
    s.ledger = s.ledger.checked_add(amount).ok_or(EmbrError::MathOverflow)?;
    emit!(PairMinted { series: series_key, owner, q, amount });
    Ok(())
}

pub fn handle_redeem_pair(ctx: Context<PairAccounts>, q: u64) -> Result<()> {
    check_q(q)?;
    let a = &ctx.accounts;
    let amount = embr_math::redeem_value(q, a.series.cap).embr()?;
    require!(a.owner_long.amount >= q && a.owner_short.amount >= q, EmbrError::InsufficientFunds);
    let tp = a.token_program.to_account_info();
    let owner_ai = a.owner.to_account_info();
    burn_tokens(&tp, &a.long_mint.to_account_info(), &a.owner_long.to_account_info(), &owner_ai, &[], q)?;
    burn_tokens(&tp, &a.short_mint.to_account_info(), &a.owner_short.to_account_info(), &owner_ai, &[], q)?;
    series_seeds!(a.series, month, bump);
    let signer = series_signer(&a.series.gpu_index, &month, &bump);
    transfer_tokens(&tp, &a.vault.to_account_info(), &a.owner_usd.to_account_info(), &a.series.to_account_info(), &[&signer], amount)?;

    let series_key = a.series.key();
    let owner = a.owner.key();
    let s = &mut ctx.accounts.series;
    s.ledger = s.ledger.checked_sub(amount).ok_or(EmbrError::MathOverflow)?;
    emit!(PairRedeemed { series: series_key, owner, q, amount });
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// stream_out
// ---------------------------------------------------------------------------------------------

#[derive(Accounts)]
#[instruction(side: u8, q: u64, payee: Pubkey, nonce: u64)]
pub struct StreamOut<'info> {
    pub owner: Signer<'info>,
    #[account(mut)]
    pub rent_payer: Signer<'info>,
    #[account(address = series.gpu_index @ EmbrError::BadAccount)]
    pub gpu_index: AccountLoader<'info, GpuIndex>,
    #[account(
        mut,
        seeds = [SERIES_SEED, series.gpu_index.as_ref(), &series.month.to_le_bytes()],
        bump = series.bump,
    )]
    pub series: Box<Account<'info, Series>>,
    /// Long or Short mint of the series, matching `side`.
    #[account(mut, constraint = side_mint.key() == series.mint_for(side) @ EmbrError::BadMint)]
    pub side_mint: Box<Account<'info, Mint>>,
    #[account(mut, token::mint = side_mint, token::authority = owner)]
    pub owner_tok: Box<Account<'info, TokenAccount>>,
    #[account(
        init,
        payer = rent_payer,
        space = 8 + Position::INIT_SPACE,
        seeds = [POSITION_SEED, series.key().as_ref(), owner.key().as_ref(), &nonce.to_le_bytes()],
        bump,
    )]
    pub position: Box<Account<'info, Position>>,
    #[account(mut, seeds = [VAULT_SEED, series.key().as_ref()], bump = series.vault_bump)]
    pub vault: Box<Account<'info, TokenAccount>>,
    /// Payee's tUSD account (any account owned by `payee`).
    #[account(
        mut,
        token::mint = vault.mint,
        constraint = payee_usd.owner == payee @ EmbrError::BadAccount,
    )]
    pub payee_usd: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handle_stream_out(ctx: Context<StreamOut>, side: u8, q: u64, payee: Pubkey, nonce: u64) -> Result<()> {
    check_side(side)?;
    check_q(q)?;
    let now = Clock::get()?.unix_timestamp;
    let series_key = ctx.accounts.series.key();
    sync_series(&mut ctx.accounts.series, series_key, &*ctx.accounts.gpu_index.load()?, now, SYNC_ALL)?;
    require!(!ctx.accounts.series.is_final(), EmbrError::MonthFinal);
    require!(ctx.accounts.owner_tok.amount >= q, EmbrError::InsufficientFunds);

    let a = &ctx.accounts;
    let tp = a.token_program.to_account_info();
    burn_tokens(&tp, &a.side_mint.to_account_info(), &a.owner_tok.to_account_info(), &a.owner.to_account_info(), &[], q)?;
    let paid_now = a.series.owed(side, q)?;
    series_seeds!(a.series, month, bump);
    let signer = series_signer(&a.series.gpu_index, &month, &bump);
    transfer_tokens(&tp, &a.vault.to_account_info(), &a.payee_usd.to_account_info(), &a.series.to_account_info(), &[&signer], paid_now)?;

    let owner = a.owner.key();
    let rent_payer = a.rent_payer.key();
    let position_key = a.position.key();
    let s = &mut ctx.accounts.series;
    let id = s.next_position_id;
    s.next_position_id += 1;
    s.ledger = s.ledger.checked_sub(paid_now).ok_or(EmbrError::MathOverflow)?;
    if side == SIDE_LONG {
        s.long_in_positions += q;
    } else {
        s.short_in_positions += q;
    }
    let opened_k = s.k;

    let p = &mut ctx.accounts.position;
    p.series = series_key;
    p.owner = owner;
    p.payee = payee;
    p.rent_payer = rent_payer;
    p.id = id;
    p.nonce = nonce;
    p.side = side;
    p.daily = true;
    p.closed = false;
    p.opened_k = opened_k;
    p.q = q;
    p.paid = paid_now;
    p.bump = ctx.bumps.position;
    p.reserved = [0; 64];

    emit!(PositionOpened { series: series_key, position: position_key, owner, payee, side, q, paid_now });
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// claim / claim_many
// ---------------------------------------------------------------------------------------------

/// Pays owed - paid for one position and marks it closed at k == N.
/// Returns the amount paid. Caller transfers; this only updates state and emits.
fn settle_claim(series: &mut Series, series_key: Pubkey, p: &mut Position, p_key: Pubkey) -> Result<u64> {
    let owed = series.owed(p.side, p.q)?;
    let amount = owed.saturating_sub(p.paid);
    p.paid = p.paid.max(owed);
    series.ledger = series.ledger.checked_sub(amount).ok_or(EmbrError::MathOverflow)?;
    emit!(Claimed { series: series_key, position: p_key, payee: p.payee, amount, owed_total: owed, k: series.k });
    if series.is_final() {
        p.closed = true;
        if p.side == SIDE_LONG {
            series.long_in_positions -= p.q;
        } else {
            series.short_in_positions -= p.q;
        }
        emit!(PositionClosed { series: series_key, position: p_key, kind: CLOSE_FINAL_CLAIM });
    }
    Ok(amount)
}

#[derive(Accounts)]
pub struct Claim<'info> {
    #[account(address = series.gpu_index @ EmbrError::BadAccount)]
    pub gpu_index: AccountLoader<'info, GpuIndex>,
    #[account(
        mut,
        seeds = [SERIES_SEED, series.gpu_index.as_ref(), &series.month.to_le_bytes()],
        bump = series.bump,
    )]
    pub series: Box<Account<'info, Series>>,
    #[account(mut, has_one = series @ EmbrError::BadAccount)]
    pub position: Box<Account<'info, Position>>,
    #[account(mut, seeds = [VAULT_SEED, series.key().as_ref()], bump = series.vault_bump)]
    pub vault: Box<Account<'info, TokenAccount>>,
    /// The stored payee's tUSD account.
    #[account(
        mut,
        token::mint = vault.mint,
        constraint = payee_usd.owner == position.payee @ EmbrError::BadAccount,
    )]
    pub payee_usd: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_claim(ctx: Context<Claim>) -> Result<()> {
    require!(!ctx.accounts.position.closed, EmbrError::PositionClosed);
    let now = Clock::get()?.unix_timestamp;
    let series_key = ctx.accounts.series.key();
    let p_key = ctx.accounts.position.key();
    let a = &mut *ctx.accounts;
    sync_series(&mut a.series, series_key, &*a.gpu_index.load()?, now, SYNC_ALL)?;
    let amount = settle_claim(&mut a.series, series_key, &mut a.position, p_key)?;
    series_seeds!(a.series, month, bump);
    let signer = series_signer(&a.series.gpu_index, &month, &bump);
    transfer_tokens(
        &a.token_program.to_account_info(),
        &a.vault.to_account_info(),
        &a.payee_usd.to_account_info(),
        &a.series.to_account_info(),
        &[&signer],
        amount,
    )
}

#[derive(Accounts)]
pub struct ClaimMany<'info> {
    #[account(address = series.gpu_index @ EmbrError::BadAccount)]
    pub gpu_index: AccountLoader<'info, GpuIndex>,
    #[account(
        mut,
        seeds = [SERIES_SEED, series.gpu_index.as_ref(), &series.month.to_le_bytes()],
        bump = series.bump,
    )]
    pub series: Box<Account<'info, Series>>,
    #[account(mut, seeds = [VAULT_SEED, series.key().as_ref()], bump = series.vault_bump)]
    pub vault: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    // remaining_accounts: (position [mut], payee tUSD token account [mut]) pairs.
}

pub fn handle_claim_many<'info>(ctx: Context<'info, ClaimMany<'info>>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let series_key = ctx.accounts.series.key();
    let a = &mut *ctx.accounts;
    sync_series(&mut a.series, series_key, &*a.gpu_index.load()?, now, SYNC_ALL)?;
    let usd_mint = a.vault.mint;
    let tp = a.token_program.to_account_info();
    let vault_ai = a.vault.to_account_info();
    let series_ai = a.series.to_account_info();

    for pair in ctx.remaining_accounts.chunks(2) {
        let [pos_ai, payee_ai] = pair else { continue };
        if !pos_ai.is_writable || !payee_ai.is_writable {
            continue;
        }
        let Ok(mut pos) = Account::<Position>::try_from(pos_ai) else { continue };
        if pos.series != series_key || pos.closed {
            continue;
        }
        let Ok(payee) = Account::<TokenAccount>::try_from(payee_ai) else { continue };
        if payee.owner != pos.payee || payee.mint != usd_mint {
            continue;
        }
        let amount = settle_claim(&mut a.series, series_key, &mut pos, pos_ai.key())?;
        series_seeds!(a.series, month, bump);
        let signer = series_signer(&a.series.gpu_index, &month, &bump);
        transfer_tokens(&tp, &vault_ai, payee_ai, &series_ai, &[&signer], amount)?;
        pos.exit(&crate::ID)?;
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// set_payout
// ---------------------------------------------------------------------------------------------

#[derive(Accounts)]
pub struct SetPayout<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner @ EmbrError::NotOwner)]
    pub position: Box<Account<'info, Position>>,
}

pub fn handle_set_payout(ctx: Context<SetPayout>, payee: Pubkey) -> Result<()> {
    require!(!ctx.accounts.position.closed, EmbrError::PositionClosed);
    ctx.accounts.position.payee = payee;
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// unstream
// ---------------------------------------------------------------------------------------------

#[derive(Accounts)]
pub struct Unstream<'info> {
    pub owner: Signer<'info>,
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
        has_one = owner @ EmbrError::NotOwner,
        has_one = series @ EmbrError::BadAccount,
        has_one = rent_payer @ EmbrError::BadAccount,
        close = rent_payer,
    )]
    pub position: Box<Account<'info, Position>>,
    /// CHECK: refund target, must equal position.rent_payer (has_one above).
    #[account(mut)]
    pub rent_payer: UncheckedAccount<'info>,
    #[account(mut, constraint = side_mint.key() == series.mint_for(position.side) @ EmbrError::BadMint)]
    pub side_mint: Box<Account<'info, Mint>>,
    #[account(mut, token::mint = side_mint)]
    pub owner_tok: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = vault.mint, token::authority = owner)]
    pub owner_usd: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [VAULT_SEED, series.key().as_ref()], bump = series.vault_bump)]
    pub vault: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_unstream(ctx: Context<Unstream>) -> Result<()> {
    require!(!ctx.accounts.position.closed, EmbrError::PositionClosed);
    let now = Clock::get()?.unix_timestamp;
    let series_key = ctx.accounts.series.key();
    let a = &mut *ctx.accounts;
    sync_series(&mut a.series, series_key, &*a.gpu_index.load()?, now, SYNC_ALL)?;
    let repaid = a.position.paid;
    let q = a.position.q;
    let side = a.position.side;
    require!(a.owner_usd.amount >= repaid, EmbrError::InsufficientFunds);

    let tp = a.token_program.to_account_info();
    transfer_tokens(&tp, &a.owner_usd.to_account_info(), &a.vault.to_account_info(), &a.owner.to_account_info(), &[], repaid)?;
    series_seeds!(a.series, month, bump);
    let signer = series_signer(&a.series.gpu_index, &month, &bump);
    mint_tokens(&tp, &a.side_mint.to_account_info(), &a.owner_tok.to_account_info(), &a.series.to_account_info(), &[&signer], q)?;

    let s = &mut a.series;
    s.ledger = s.ledger.checked_add(repaid).ok_or(EmbrError::MathOverflow)?;
    if side == SIDE_LONG {
        s.long_in_positions -= q;
    } else {
        s.short_in_positions -= q;
    }
    // The position account is closed (rent to rent_payer) when the instruction ends.
    let position = a.position.key();
    emit!(Unstreamed { series: series_key, position, owner: a.owner.key(), q, repaid });
    emit!(PositionClosed { series: series_key, position, kind: CLOSE_UNSTREAM });
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// settle
// ---------------------------------------------------------------------------------------------

#[derive(Accounts)]
#[instruction(side: u8)]
pub struct Settle<'info> {
    pub owner: Signer<'info>,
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
    #[account(mut, token::mint = vault.mint)]
    pub owner_usd: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [VAULT_SEED, series.key().as_ref()], bump = series.vault_bump)]
    pub vault: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_settle(ctx: Context<Settle>, side: u8, q: u64) -> Result<()> {
    check_side(side)?;
    check_q(q)?;
    let a = &mut *ctx.accounts;
    require!(a.series.is_final(), EmbrError::MonthNotFinal);
    require!(a.owner_tok.amount >= q, EmbrError::InsufficientFunds);
    let amount = a.series.settle_value(side, q)?;
    let tp = a.token_program.to_account_info();
    burn_tokens(&tp, &a.side_mint.to_account_info(), &a.owner_tok.to_account_info(), &a.owner.to_account_info(), &[], q)?;
    series_seeds!(a.series, month, bump);
    let signer = series_signer(&a.series.gpu_index, &month, &bump);
    transfer_tokens(&tp, &a.vault.to_account_info(), &a.owner_usd.to_account_info(), &a.series.to_account_info(), &[&signer], amount)?;
    let series_key = a.series.key();
    a.series.ledger = a.series.ledger.checked_sub(amount).ok_or(EmbrError::MathOverflow)?;
    emit!(SettledTokens { series: series_key, owner: a.owner.key(), side, q, amount });
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// sync
// ---------------------------------------------------------------------------------------------

#[derive(Accounts)]
pub struct SyncSeries<'info> {
    #[account(address = series.gpu_index @ EmbrError::BadAccount)]
    pub gpu_index: AccountLoader<'info, GpuIndex>,
    #[account(
        mut,
        seeds = [SERIES_SEED, series.gpu_index.as_ref(), &series.month.to_le_bytes()],
        bump = series.bump,
    )]
    pub series: Box<Account<'info, Series>>,
}

pub fn handle_sync(ctx: Context<SyncSeries>, max_days: u8) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let series_key = ctx.accounts.series.key();
    sync_series(&mut ctx.accounts.series, series_key, &*ctx.accounts.gpu_index.load()?, now, max_days)?;
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// reclaim_position_rent
// ---------------------------------------------------------------------------------------------

#[derive(Accounts)]
pub struct ReclaimPositionRent<'info> {
    #[account(mut)]
    pub rent_payer: Signer<'info>,
    #[account(
        mut,
        has_one = rent_payer @ EmbrError::BadAccount,
        constraint = position.closed @ EmbrError::PositionOpen,
        close = rent_payer,
    )]
    pub position: Box<Account<'info, Position>>,
}

pub fn handle_reclaim_position_rent(_ctx: Context<ReclaimPositionRent>) -> Result<()> {
    Ok(())
}
