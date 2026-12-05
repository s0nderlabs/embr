//! embr: trade the daily price of AI compute (GPU-hours) on Solana.
//! P0 scaffold. The full program is specified in docs/DESIGN.md.
use anchor_lang::prelude::*;

pub mod error;

declare_id!("embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj");

#[program]
pub mod embr {
    use super::*;

    /// Toolchain check: logs a greeting. Replaced by the real instruction set in P1.
    pub fn hello(_ctx: Context<Hello>) -> Result<()> {
        msg!("embr: hello from {}", crate::ID);
        Ok(())
    }
}

#[derive(Accounts)]
pub struct Hello {}
