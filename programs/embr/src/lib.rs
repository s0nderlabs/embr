//! embr: trade the daily price of AI compute (GPU-hours) on Solana.
//! Interface v0 final (IDL v0). The full program is specified in docs/DESIGN.md.
//! Names, args, accounts, seeds, events and errors here are frozen; handler bodies marked
//! TODO(phoenix) are filled in later without changing the interface. All calendar and payout
//! math comes from crates/embr-math.
use anchor_lang::prelude::*;

pub mod constants;
pub mod error;
pub mod events;
pub mod instructions;
pub mod state;
pub mod util;

pub use instructions::*;

declare_id!("embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj");

#[program]
pub mod embr {
    use super::*;

    // ---------------- Admin and setup ----------------

    /// Creates Config, Exec and exec_usd. Verifies the tUSD mint. Only the program's upgrade
    /// authority can call it (it becomes the admin).
    pub fn initialize(ctx: Context<Initialize>, params: InitializeParams) -> Result<()> {
        instructions::admin::handle_initialize(ctx, params)
    }

    pub fn set_roles(
        ctx: Context<SetRoles>,
        faucet_operators: [Pubkey; 2],
        cre_forwarder: Pubkey,
        cre_transmitter: Pubkey,
        cre_workflow_owner: [u8; 20],
        cre_workflow_name: [u8; 10],
    ) -> Result<()> {
        instructions::admin::handle_set_roles(
            ctx,
            faucet_operators,
            cre_forwarder,
            cre_transmitter,
            cre_workflow_owner,
            cre_workflow_name,
        )
    }

    pub fn set_faucet_params(
        ctx: Context<SetFaucetParams>,
        drip_amount: u64,
        drip_lamports: u64,
        drip_period_secs: u32,
        faucet_cap_total: u64,
    ) -> Result<()> {
        instructions::admin::handle_set_faucet_params(ctx, drip_amount, drip_lamports, drip_period_secs, faucet_cap_total)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn register_gpu(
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
        instructions::admin::handle_register_gpu(
            ctx, gpu_id, label, demo, day_secs, epoch_ts, epoch_day, grace_secs, method_hash, first_day, posters,
        )
    }

    pub fn set_posters(ctx: Context<SetPosters>, posters: [Pubkey; 2]) -> Result<()> {
        instructions::admin::handle_set_posters(ctx, posters)
    }

    /// Stores the Phoenix Long/tUSD and Short/tUSD markets after checking their headers.
    pub fn set_markets(ctx: Context<SetMarkets>) -> Result<()> {
        instructions::admin::handle_set_markets(ctx)
    }

    /// Mints tUSD for the keeper's market-making float (counts against faucet_cap_total).
    pub fn mint_float(ctx: Context<MintFloat>, amount: u64) -> Result<()> {
        instructions::admin::handle_mint_float(ctx, amount)
    }

    // ---------------- Index (daily price) ----------------

    /// `held_mask` bit i = values[i] was HELD (bits at or above values.len() must be 0).
    pub fn post_fix(
        ctx: Context<PostFix>,
        day: u32,
        values: Vec<u32>,
        held_mask: u16,
        evidence_hash: [u8; 32],
    ) -> Result<()> {
        instructions::index::handle_post_fix(ctx, day, values, held_mask, evidence_hash)
    }

    /// Chainlink CRE receiver: same logic as post_fix with flag CRE.
    pub fn on_report(ctx: Context<OnReport>, metadata: Vec<u8>, report: Vec<u8>) -> Result<()> {
        instructions::index::handle_on_report(ctx, metadata, report)
    }

    pub fn carry_fix(ctx: Context<CarryFix>, day: u32) -> Result<()> {
        instructions::index::handle_carry_fix(ctx, day)
    }

    // ---------------- Series ----------------

    pub fn list_series(ctx: Context<ListSeries>, month: u32) -> Result<()> {
        instructions::series::handle_list_series(ctx, month)
    }

    pub fn mint_pair(ctx: Context<PairAccounts>, q: u64) -> Result<()> {
        instructions::series::handle_mint_pair(ctx, q)
    }

    pub fn redeem_pair(ctx: Context<PairAccounts>, q: u64) -> Result<()> {
        instructions::series::handle_redeem_pair(ctx, q)
    }

    pub fn stream_out(ctx: Context<StreamOut>, side: u8, q: u64, payee: Pubkey, nonce: u64) -> Result<()> {
        instructions::series::handle_stream_out(ctx, side, q, payee, nonce)
    }

    pub fn claim(ctx: Context<Claim>) -> Result<()> {
        instructions::series::handle_claim(ctx)
    }

    /// remaining_accounts: (position, payee tUSD account) pairs; bad pairs are skipped.
    pub fn claim_many<'info>(ctx: Context<'info, ClaimMany<'info>>) -> Result<()> {
        instructions::series::handle_claim_many(ctx)
    }

    pub fn set_payout(ctx: Context<SetPayout>, payee: Pubkey) -> Result<()> {
        instructions::series::handle_set_payout(ctx, payee)
    }

    pub fn unstream(ctx: Context<Unstream>) -> Result<()> {
        instructions::series::handle_unstream(ctx)
    }

    pub fn settle(ctx: Context<Settle>, side: u8, q: u64) -> Result<()> {
        instructions::series::handle_settle(ctx, side, q)
    }

    pub fn sync(ctx: Context<SyncSeries>, max_days: u8) -> Result<()> {
        instructions::series::handle_sync(ctx, max_days)
    }

    pub fn reclaim_position_rent(ctx: Context<ReclaimPositionRent>) -> Result<()> {
        instructions::series::handle_reclaim_position_rent(ctx)
    }

    // ---------------- Trading (Phoenix): intents ----------------

    #[allow(clippy::too_many_arguments)]
    pub fn create_intent(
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
        instructions::trading::handle_create_intent(
            ctx, nonce, position_nonce, side, q, trigger_kind, trigger_value, max_price, daily, expiry,
        )
    }

    pub fn execute_intent(ctx: Context<ExecuteIntent>) -> Result<()> {
        instructions::trading::handle_execute_intent(ctx)
    }

    pub fn cancel_intent(ctx: Context<CancelIntent>) -> Result<()> {
        instructions::trading::handle_cancel_intent(ctx)
    }

    pub fn expire_intent(ctx: Context<ExpireIntent>) -> Result<()> {
        instructions::trading::handle_expire_intent(ctx)
    }

    // ---------------- Trading (Phoenix): AI agents ----------------

    pub fn create_allowance(
        ctx: Context<CreateAllowance>,
        agent: Pubkey,
        budget: u64,
        cap_per_trade: u64,
        trades_per_day: u8,
        end_ts: i64,
    ) -> Result<()> {
        instructions::trading::handle_create_allowance(ctx, agent, budget, cap_per_trade, trades_per_day, end_ts)
    }

    pub fn update_allowance(
        ctx: Context<UpdateAllowance>,
        cap_per_trade: u64,
        trades_per_day: u8,
        end_ts: i64,
        add_budget: u64,
    ) -> Result<()> {
        instructions::trading::handle_update_allowance(ctx, cap_per_trade, trades_per_day, end_ts, add_budget)
    }

    pub fn agent_trade(
        ctx: Context<AgentTradeAccounts>,
        side: u8,
        q: u64,
        max_price: u32,
        daily: bool,
        nonce: u64,
    ) -> Result<()> {
        instructions::trading::handle_agent_trade(ctx, side, q, max_price, daily, nonce)
    }

    pub fn request_approval(
        ctx: Context<RequestApproval>,
        nonce: u64,
        side: u8,
        q: u64,
        max_price: u32,
        daily: bool,
        expires_ts: i64,
    ) -> Result<()> {
        instructions::trading::handle_request_approval(ctx, nonce, side, q, max_price, daily, expires_ts)
    }

    pub fn approve_trade(ctx: Context<ApproveTrade>) -> Result<()> {
        instructions::trading::handle_approve_trade(ctx)
    }

    /// Anyone, after expires_ts: closes the Approval and refunds its rent.
    pub fn close_approval(ctx: Context<CloseApproval>) -> Result<()> {
        instructions::trading::handle_close_approval(ctx)
    }

    pub fn revoke_allowance(ctx: Context<RevokeAllowance>) -> Result<()> {
        instructions::trading::handle_revoke_allowance(ctx)
    }

    // ---------------- Faucet ----------------

    pub fn faucet(ctx: Context<Faucet>) -> Result<()> {
        instructions::faucet::handle_faucet(ctx)
    }
}
