//! Admin and setup: initialize, set_roles, set_faucet_params, register_gpu, set_posters,
//! set_markets, mint_float.
use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::{constants::*, error::EmbrError, events::*, state::*, util::*};

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct InitializeParams {
    pub drip_amount: u64,
    pub drip_lamports: u64,
    pub drip_period_secs: u32,
    pub faucet_cap_total: u64,
    /// Phoenix Legacy program id (PHOENIX_PROGRAM_ID on devnet).
    pub phoenix_program: Pubkey,
}

// ---------------------------------------------------------------------------------------------
// initialize
// ---------------------------------------------------------------------------------------------

#[derive(Accounts)]
pub struct Initialize<'info> {
    /// Must be the program's upgrade authority, so nobody can front-run the deployer.
    pub admin: Signer<'info>,
    #[account(constraint = program.programdata_address()? == Some(program_data.key()) @ EmbrError::NotUpgradeAuthority)]
    pub program: Program<'info, crate::program::Embr>,
    #[account(constraint = program_data.upgrade_authority_address == Some(admin.key()) @ EmbrError::NotUpgradeAuthority)]
    pub program_data: Box<Account<'info, ProgramData>>,
    #[account(mut)]
    pub rent_payer: Signer<'info>,
    #[account(
        init,
        payer = rent_payer,
        space = 8 + Config::INIT_SPACE,
        seeds = [CONFIG_SEED],
        bump,
    )]
    pub config: Box<Account<'info, Config>>,
    #[account(
        init,
        payer = rent_payer,
        space = 8 + Exec::INIT_SPACE,
        seeds = [EXEC_SEED],
        bump,
    )]
    pub exec: Box<Account<'info, Exec>>,
    /// tUSD keypair mint. Must already have mint authority = config PDA, 6 decimals,
    /// no freeze authority and zero supply.
    pub usd_mint: Box<Account<'info, Mint>>,
    #[account(
        init,
        payer = rent_payer,
        seeds = [EXEC_USD_SEED],
        bump,
        token::mint = usd_mint,
        token::authority = exec,
    )]
    pub exec_usd: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handle_initialize(ctx: Context<Initialize>, params: InitializeParams) -> Result<()> {
    let mint = &ctx.accounts.usd_mint;
    check_fresh_mint(mint, &ctx.accounts.config.key())?;
    require!(params.drip_period_secs > 0, EmbrError::BadParams);
    require!(params.phoenix_program != Pubkey::default(), EmbrError::BadParams);

    let config = &mut ctx.accounts.config;
    config.admin = ctx.accounts.admin.key();
    config.usd_mint = mint.key();
    config.faucet_operators = [Pubkey::default(); 2];
    config.cre_forwarder = Pubkey::default();
    config.cre_transmitter = Pubkey::default();
    config.cre_workflow_owner = [0; 20];
    config.cre_workflow_name = [0; 10];
    config.drip_amount = params.drip_amount;
    config.drip_lamports = params.drip_lamports;
    config.drip_period_secs = params.drip_period_secs;
    config.faucet_cap_total = params.faucet_cap_total;
    config.faucet_dripped = 0;
    config.phoenix_program = params.phoenix_program;
    config.bump = ctx.bumps.config;
    config.reserved = [0; 64];

    let exec = &mut ctx.accounts.exec;
    exec.bump = ctx.bumps.exec;
    exec.exec_usd_bump = ctx.bumps.exec_usd;
    exec.reserved = [0; 64];
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// set_roles
// ---------------------------------------------------------------------------------------------

#[derive(Accounts)]
pub struct SetRoles<'info> {
    pub admin: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ EmbrError::NotAdmin)]
    pub config: Box<Account<'info, Config>>,
}

pub fn handle_set_roles(
    ctx: Context<SetRoles>,
    faucet_operators: [Pubkey; 2],
    cre_forwarder: Pubkey,
    cre_transmitter: Pubkey,
    cre_workflow_owner: [u8; 20],
    cre_workflow_name: [u8; 10],
) -> Result<()> {
    // Fail closed: a CRE forwarder can only be enabled together with a workflow owner, and,
    // unless it is the Keystone forwarder (DON signatures), with a transmitter pin.
    // A workflow name is only unique per owner (docs/CRE.md section 4).
    require!(cre_workflow_name == [0; 10] || cre_workflow_owner != [0; 20], EmbrError::BadParams);
    if cre_forwarder != Pubkey::default() {
        require!(cre_workflow_owner != [0; 20], EmbrError::BadParams);
        require!(
            cre_transmitter != Pubkey::default()
                || cre_forwarder == crate::instructions::index::KEYSTONE_AUTHORITY_DEVNET,
            EmbrError::BadParams
        );
    }
    let config = &mut ctx.accounts.config;
    config.faucet_operators = faucet_operators;
    config.cre_forwarder = cre_forwarder;
    config.cre_transmitter = cre_transmitter;
    config.cre_workflow_owner = cre_workflow_owner;
    config.cre_workflow_name = cre_workflow_name;
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// set_faucet_params
// ---------------------------------------------------------------------------------------------

#[derive(Accounts)]
pub struct SetFaucetParams<'info> {
    pub admin: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ EmbrError::NotAdmin)]
    pub config: Box<Account<'info, Config>>,
}

pub fn handle_set_faucet_params(
    ctx: Context<SetFaucetParams>,
    drip_amount: u64,
    drip_lamports: u64,
    drip_period_secs: u32,
    faucet_cap_total: u64,
) -> Result<()> {
    require!(drip_period_secs > 0, EmbrError::BadParams);
    let config = &mut ctx.accounts.config;
    config.drip_amount = drip_amount;
    config.drip_lamports = drip_lamports;
    config.drip_period_secs = drip_period_secs;
    // Lowering the cap below what was already minted simply stops further drips.
    config.faucet_cap_total = faucet_cap_total;
    emit!(FaucetParamsSet { drip_amount, drip_lamports, drip_period_secs, faucet_cap_total });
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// register_gpu
// ---------------------------------------------------------------------------------------------

#[derive(Accounts)]
#[instruction(gpu_id: [u8; 8])]
pub struct RegisterGpu<'info> {
    pub admin: Signer<'info>,
    #[account(mut)]
    pub rent_payer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ EmbrError::NotAdmin)]
    pub config: Box<Account<'info, Config>>,
    #[account(
        init,
        payer = rent_payer,
        space = 8 + GPU_INDEX_SPACE,
        seeds = [GPU_SEED, gpu_id.as_ref()],
        bump,
    )]
    pub gpu_index: AccountLoader<'info, GpuIndex>,
    pub system_program: Program<'info, System>,
}

#[allow(clippy::too_many_arguments)]
pub fn handle_register_gpu(
    ctx: Context<RegisterGpu>,
    gpu_id: [u8; 8],
    label: [u8; 16],
    demo: bool,
    day_secs: u32,
    epoch_ts: i64,
    epoch_day: u32,
    grace_secs: u32,
    method_hash: [u8; 32],
    first_day: u32,
    posters: [Pubkey; 2],
) -> Result<()> {
    require!(day_secs > 0, EmbrError::BadParams);
    require!(first_day >= epoch_day, EmbrError::BadParams);

    let mut g = ctx.accounts.gpu_index.load_init()?;
    g.gpu_id = gpu_id;
    g.label = label;
    g.posters = posters;
    g.demo = demo as u8;
    g.day_secs = day_secs;
    g.epoch_ts = epoch_ts;
    g.epoch_day = epoch_day;
    g.grace_secs = grace_secs;
    g.method_hash = method_hash;
    g.first_day = first_day;
    g.first_value = 0;
    g.has_first = 0;
    g.next_day = first_day;
    g.last_value = 0;
    // The ring is already zero (fresh account); a [Fix; RING] temporary would not fit the SBF stack.
    g.bump = ctx.bumps.gpu_index;
    g.reserved = [0; 64];
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// set_posters
// ---------------------------------------------------------------------------------------------

#[derive(Accounts)]
pub struct SetPosters<'info> {
    pub admin: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ EmbrError::NotAdmin)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut)]
    pub gpu_index: AccountLoader<'info, GpuIndex>,
}

pub fn handle_set_posters(ctx: Context<SetPosters>, posters: [Pubkey; 2]) -> Result<()> {
    ctx.accounts.gpu_index.load_mut()?.posters = posters;
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// set_markets
// ---------------------------------------------------------------------------------------------

#[derive(Accounts)]
pub struct SetMarkets<'info> {
    pub admin: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ EmbrError::NotAdmin)]
    pub config: Box<Account<'info, Config>>,
    #[account(
        mut,
        seeds = [SERIES_SEED, series.gpu_index.as_ref(), &series.month.to_le_bytes()],
        bump = series.bump,
    )]
    pub series: Box<Account<'info, Series>>,
    /// CHECK: Phoenix market for Long/tUSD; owner and header checked in the handler.
    #[account(owner = config.phoenix_program @ EmbrError::BadMarket)]
    pub long_market: UncheckedAccount<'info>,
    /// CHECK: Phoenix market for Short/tUSD; owner and header checked in the handler.
    #[account(owner = config.phoenix_program @ EmbrError::BadMarket)]
    pub short_market: UncheckedAccount<'info>,
}

/// Byte offsets inside a Phoenix Legacy MarketHeader (repr(C), all fields 8-aligned).
mod phoenix_header {
    pub const STATUS: usize = 8;
    pub const BASE_DECIMALS: usize = 40;
    pub const BASE_MINT: usize = 48;
    pub const BASE_LOT_SIZE: usize = 112;
    pub const QUOTE_DECIMALS: usize = 120;
    pub const QUOTE_MINT: usize = 128;
    pub const QUOTE_LOT_SIZE: usize = 192;
    pub const TICK_SIZE: usize = 200;
    pub const LEN: usize = 576;
    pub const STATUS_ACTIVE: u64 = 1;
}

fn read_u64(d: &[u8], o: usize) -> u64 {
    u64::from_le_bytes(d[o..o + 8].try_into().unwrap())
}

fn read_u32(d: &[u8], o: usize) -> u32 {
    u32::from_le_bytes(d[o..o + 4].try_into().unwrap())
}

/// Checks a Phoenix MarketHeader against the DESIGN 8 convention: base = `base_mint`,
/// quote = tUSD, both 6 decimals, base lot 10_000 atoms (100 lots per token),
/// quote lot 1 atom, tick 10_000 atoms per base unit ($0.01), status Active.
fn check_market(info: &AccountInfo, base_mint: &Pubkey, usd_mint: &Pubkey) -> Result<()> {
    use phoenix_header::*;
    let data = info.try_borrow_data()?;
    require!(data.len() >= LEN, EmbrError::BadMarket);
    require!(read_u64(&data, STATUS) == STATUS_ACTIVE, EmbrError::BadMarket);
    require!(&data[BASE_MINT..BASE_MINT + 32] == base_mint.as_ref(), EmbrError::BadMarket);
    require!(&data[QUOTE_MINT..QUOTE_MINT + 32] == usd_mint.as_ref(), EmbrError::BadMarket);
    require!(read_u32(&data, BASE_DECIMALS) == DECIMALS as u32, EmbrError::BadMarket);
    require!(read_u32(&data, QUOTE_DECIMALS) == DECIMALS as u32, EmbrError::BadMarket);
    require!(read_u64(&data, BASE_LOT_SIZE) == TRADE_LOT, EmbrError::BadMarket);
    require!(read_u64(&data, QUOTE_LOT_SIZE) == 1, EmbrError::BadMarket);
    require!(read_u64(&data, TICK_SIZE) == TICK as u64, EmbrError::BadMarket);
    Ok(())
}

pub fn handle_set_markets(ctx: Context<SetMarkets>) -> Result<()> {
    let usd = ctx.accounts.config.usd_mint;
    let series = &mut ctx.accounts.series;
    check_market(&ctx.accounts.long_market.to_account_info(), &series.long_mint, &usd)?;
    check_market(&ctx.accounts.short_market.to_account_info(), &series.short_mint, &usd)?;
    series.long_market = ctx.accounts.long_market.key();
    series.short_market = ctx.accounts.short_market.key();
    emit!(MarketsSet {
        series: series.key(),
        long_market: series.long_market,
        short_market: series.short_market,
    });
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// mint_float
// ---------------------------------------------------------------------------------------------

#[derive(Accounts)]
pub struct MintFloat<'info> {
    pub admin: Signer<'info>,
    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = admin @ EmbrError::NotAdmin,
        has_one = usd_mint @ EmbrError::BadMint,
    )]
    pub config: Box<Account<'info, Config>>,
    #[account(mut)]
    pub usd_mint: Box<Account<'info, Mint>>,
    /// Any tUSD token account (the keeper's market-making float).
    #[account(mut, token::mint = usd_mint)]
    pub to: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_mint_float(ctx: Context<MintFloat>, amount: u64) -> Result<()> {
    require!(amount > 0, EmbrError::ZeroAmount);
    let config = &mut ctx.accounts.config;
    let total = config.faucet_dripped.checked_add(amount).ok_or(EmbrError::MathOverflow)?;
    require!(total <= config.faucet_cap_total, EmbrError::FaucetCapReached);
    config.faucet_dripped = total;
    let bump = [config.bump];
    let seeds: &[&[u8]] = &[CONFIG_SEED, &bump];
    mint_tokens(
        &ctx.accounts.token_program.to_account_info(),
        &ctx.accounts.usd_mint.to_account_info(),
        &ctx.accounts.to.to_account_info(),
        &ctx.accounts.config.to_account_info(),
        &[seeds],
        amount,
    )
}
