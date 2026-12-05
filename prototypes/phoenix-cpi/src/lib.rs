//! Throwaway prototype for embr (not deployed with the product).
//!
//! Question: can an Anchor 1.2.2 program CPI Phoenix Legacy `Swap` (IOC) with a
//! PDA as the trader, using PDA-owned token accounts and NO seat?
//!
//! The PDA layout mirrors docs/DESIGN.md: `Exec` = ["exec"], quote escrow
//! `exec_usd` = ["exec_usd"], per-mint scratch `exec_tok` = ["exec_tok", mint].
//! Everything here is written fresh from the Phoenix account and borsh layouts
//! (see docs/PHOENIX.md). No Phoenix crate is used.
use anchor_lang::prelude::*;
use anchor_lang::solana_program::{
    instruction::{AccountMeta, Instruction},
    program::{invoke_signed, set_return_data},
};
use anchor_spl::token::{Mint, Token, TokenAccount};

declare_id!("2xpwG6L7XQMa6EQ9uaS3NjfeWesoBCZHqYFQyh1R6M5k");

pub const PHOENIX_ID: Pubkey = pubkey!("PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY");
/// Phoenix log authority, PDA of Phoenix with seeds ["log"].
pub const PHOENIX_LOG_AUTHORITY: Pubkey = pubkey!("7aDTsspkQNGKmrexAN7FLx9oxU3iPczSSvHNggyuqYkR");
/// First 8 bytes of every Phoenix market account (u64 LE).
pub const MARKET_DISCRIMINANT: u64 = 8_167_313_896_524_341_111;

pub const SIDE_BID: u8 = 0; // buy base with quote
pub const SIDE_ASK: u8 = 1; // sell base for quote

/// Phoenix market header offsets (header is 576 bytes, repr(C)).
pub mod header {
    pub const STATUS: usize = 8;
    pub const BASE_MINT: usize = 48;
    pub const BASE_VAULT: usize = 80;
    pub const BASE_LOT_SIZE: usize = 112;
    pub const QUOTE_MINT: usize = 128;
    pub const QUOTE_VAULT: usize = 160;
    pub const LEN: usize = 576;
}

/// Borsh bytes of Phoenix instruction 0 (`Swap`) with an
/// `OrderPacket::ImmediateOrCancel` that must fill in full:
/// `min_base_lots_to_fill == num_base_lots`, price limit always set, no match
/// limit, self trade = Abort, wallet funds (not deposited funds), no expiry.
/// 65 bytes: tag 0 + packet 64.
pub fn ioc_swap_data(side: u8, price_in_ticks: u64, num_base_lots: u64) -> Vec<u8> {
    let mut d = Vec::with_capacity(65);
    d.push(0u8); // PhoenixInstruction::Swap
    d.push(2u8); // OrderPacket::ImmediateOrCancel
    d.push(side); // Side: 0 Bid, 1 Ask
    d.push(1u8); // price_in_ticks: Some
    d.extend_from_slice(&price_in_ticks.to_le_bytes());
    d.extend_from_slice(&num_base_lots.to_le_bytes()); // num_base_lots
    d.extend_from_slice(&0u64.to_le_bytes()); // num_quote_lots
    d.extend_from_slice(&num_base_lots.to_le_bytes()); // min_base_lots_to_fill (full fill)
    d.extend_from_slice(&0u64.to_le_bytes()); // min_quote_lots_to_fill
    d.push(0u8); // self_trade_behavior: Abort
    d.push(0u8); // match_limit: None
    d.extend_from_slice(&0u128.to_le_bytes()); // client_order_id
    d.push(0u8); // use_only_deposited_funds: false
    d.push(0u8); // last_valid_slot: None
    d.push(0u8); // last_valid_unix_timestamp_in_seconds: None
    d
}

fn read_pubkey(data: &[u8], at: usize) -> Pubkey {
    Pubkey::new_from_array(data[at..at + 32].try_into().unwrap())
}

fn read_u64(data: &[u8], at: usize) -> u64 {
    u64::from_le_bytes(data[at..at + 8].try_into().unwrap())
}

#[program]
pub mod phoenix_cpi {
    use super::*;

    /// Create the quote escrow `["exec_usd"]` (authority = Exec PDA).
    pub fn init_exec_usd(_ctx: Context<InitExecUsd>) -> Result<()> {
        Ok(())
    }

    /// Create a per-mint scratch account `["exec_tok", mint]` (authority = Exec PDA).
    pub fn init_exec_tok(_ctx: Context<InitExecTok>) -> Result<()> {
        Ok(())
    }

    /// IOC swap on Phoenix with the Exec PDA as trader. `side` 0 = buy base,
    /// 1 = sell base. `num_base_lots` must fill in full at `price_in_ticks` or
    /// better, otherwise Phoenix fails the whole transaction. The fill is then
    /// measured from token balance deltas and returned as return data:
    /// (base_atoms_moved u64 LE, quote_atoms_moved u64 LE).
    ///
    /// PROTOTYPE ONLY, NOT SAFE: there is no caller authorization and the market
    /// is accepted on owner + header match alone, so anyone could point it at
    /// their own market and drain `exec_usd`. Production must pin
    /// market == series.long_market / short_market for the side, check the base
    /// mint == the series side mint and quote mint == config.usd_mint, and spend
    /// escrow only for an authorized Intent / AgentAllowance / Approval whose
    /// limits it enforces. See docs/PHOENIX.md section 5, "Production requirements".
    pub fn swap(ctx: Context<PhoenixSwap>, side: u8, num_base_lots: u64, price_in_ticks: u64) -> Result<()> {
        require!(side == SIDE_BID || side == SIDE_ASK, ProtoError::BadSide);
        require!(num_base_lots > 0 && price_in_ticks > 0, ProtoError::ZeroAmount);

        // Validate the market header against the accounts we were given.
        let base_lot_size = {
            let data = ctx.accounts.market.try_borrow_data()?;
            require!(data.len() >= header::LEN, ProtoError::BadMarket);
            require!(read_u64(&data, 0) == MARKET_DISCRIMINANT, ProtoError::BadMarket);
            require!(read_u64(&data, header::STATUS) == 1, ProtoError::MarketNotActive);
            require_keys_eq!(read_pubkey(&data, header::BASE_MINT), ctx.accounts.base_account.mint, ProtoError::BadMarket);
            require_keys_eq!(read_pubkey(&data, header::QUOTE_MINT), ctx.accounts.quote_account.mint, ProtoError::BadMarket);
            require_keys_eq!(read_pubkey(&data, header::BASE_VAULT), ctx.accounts.base_vault.key(), ProtoError::BadMarket);
            require_keys_eq!(read_pubkey(&data, header::QUOTE_VAULT), ctx.accounts.quote_vault.key(), ProtoError::BadMarket);
            read_u64(&data, header::BASE_LOT_SIZE)
        };

        let base_before = ctx.accounts.base_account.amount;
        let quote_before = ctx.accounts.quote_account.amount;

        let ix = Instruction {
            program_id: PHOENIX_ID,
            accounts: vec![
                AccountMeta::new_readonly(PHOENIX_ID, false),
                AccountMeta::new_readonly(PHOENIX_LOG_AUTHORITY, false),
                AccountMeta::new(ctx.accounts.market.key(), false),
                AccountMeta::new_readonly(ctx.accounts.exec.key(), true),
                AccountMeta::new(ctx.accounts.base_account.key(), false),
                AccountMeta::new(ctx.accounts.quote_account.key(), false),
                AccountMeta::new(ctx.accounts.base_vault.key(), false),
                AccountMeta::new(ctx.accounts.quote_vault.key(), false),
                AccountMeta::new_readonly(ctx.accounts.token_program.key(), false),
            ],
            data: ioc_swap_data(side, price_in_ticks, num_base_lots),
        };
        let bump = [ctx.bumps.exec];
        let seeds: &[&[u8]] = &[b"exec", &bump];
        invoke_signed(
            &ix,
            &[
                ctx.accounts.phoenix_program.to_account_info(),
                ctx.accounts.log_authority.to_account_info(),
                ctx.accounts.market.to_account_info(),
                ctx.accounts.exec.to_account_info(),
                ctx.accounts.base_account.to_account_info(),
                ctx.accounts.quote_account.to_account_info(),
                ctx.accounts.base_vault.to_account_info(),
                ctx.accounts.quote_vault.to_account_info(),
                ctx.accounts.token_program.to_account_info(),
            ],
            &[seeds],
        )?;

        ctx.accounts.base_account.reload()?;
        ctx.accounts.quote_account.reload()?;
        let base_after = ctx.accounts.base_account.amount;
        let quote_after = ctx.accounts.quote_account.amount;
        let want_base = num_base_lots.checked_mul(base_lot_size).ok_or(ProtoError::MathOverflow)?;

        let (base_moved, quote_moved) = if side == SIDE_BID {
            (
                base_after.checked_sub(base_before).ok_or(ProtoError::FillIncomplete)?,
                quote_before.checked_sub(quote_after).ok_or(ProtoError::FillIncomplete)?,
            )
        } else {
            (
                base_before.checked_sub(base_after).ok_or(ProtoError::FillIncomplete)?,
                quote_after.checked_sub(quote_before).ok_or(ProtoError::FillIncomplete)?,
            )
        };
        require!(base_moved == want_base, ProtoError::FillIncomplete);
        msg!("phoenix-cpi: side={} base_atoms={} quote_atoms={}", side, base_moved, quote_moved);
        let mut ret = [0u8; 16];
        ret[..8].copy_from_slice(&base_moved.to_le_bytes());
        ret[8..].copy_from_slice(&quote_moved.to_le_bytes());
        set_return_data(&ret);
        Ok(())
    }
}

#[derive(Accounts)]
pub struct InitExecUsd<'info> {
    #[account(mut)]
    pub rent_payer: Signer<'info>,
    /// CHECK: PDA used only as token authority and Phoenix trader signer.
    #[account(seeds = [b"exec"], bump)]
    pub exec: UncheckedAccount<'info>,
    pub usd_mint: Account<'info, Mint>,
    #[account(
        init,
        payer = rent_payer,
        token::mint = usd_mint,
        token::authority = exec,
        token::token_program = token_program,
        seeds = [b"exec_usd"],
        bump
    )]
    pub exec_usd: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct InitExecTok<'info> {
    #[account(mut)]
    pub rent_payer: Signer<'info>,
    /// CHECK: PDA used only as token authority and Phoenix trader signer.
    #[account(seeds = [b"exec"], bump)]
    pub exec: UncheckedAccount<'info>,
    pub mint: Account<'info, Mint>,
    #[account(
        init,
        payer = rent_payer,
        token::mint = mint,
        token::authority = exec,
        token::token_program = token_program,
        seeds = [b"exec_tok", mint.key().as_ref()],
        bump
    )]
    pub exec_tok: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct PhoenixSwap<'info> {
    /// CHECK: address pinned to Phoenix Legacy.
    #[account(address = PHOENIX_ID)]
    pub phoenix_program: UncheckedAccount<'info>,
    /// CHECK: address pinned to the Phoenix log authority PDA.
    #[account(address = PHOENIX_LOG_AUTHORITY)]
    pub log_authority: UncheckedAccount<'info>,
    /// CHECK: owner pinned to Phoenix; header parsed in the handler. Production
    /// must also pin the key to the series' stored market (see `swap`).
    #[account(mut, owner = PHOENIX_ID)]
    pub market: UncheckedAccount<'info>,
    /// CHECK: PDA, signs the Phoenix CPI as trader.
    #[account(seeds = [b"exec"], bump)]
    pub exec: UncheckedAccount<'info>,
    #[account(mut, seeds = [b"exec_tok", base_account.mint.as_ref()], bump, token::authority = exec)]
    pub base_account: Account<'info, TokenAccount>,
    #[account(mut, seeds = [b"exec_usd"], bump, token::authority = exec)]
    pub quote_account: Account<'info, TokenAccount>,
    /// CHECK: checked against the market header.
    #[account(mut)]
    pub base_vault: UncheckedAccount<'info>,
    /// CHECK: checked against the market header.
    #[account(mut)]
    pub quote_vault: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

#[error_code]
pub enum ProtoError {
    #[msg("side must be 0 (bid) or 1 (ask)")]
    BadSide,
    #[msg("zero amount")]
    ZeroAmount,
    #[msg("not a Phoenix market for these accounts")]
    BadMarket,
    #[msg("market not active")]
    MarketNotActive,
    #[msg("fill incomplete")]
    FillIncomplete,
    #[msg("math overflow")]
    MathOverflow,
}
