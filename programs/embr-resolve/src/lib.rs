//! embr-resolve: a permissionless oracle adapter that resolves pm-AMM bet vaults from embr's
//! posted daily GPU price (docs/FORECAST.md).
//!
//! 1. A bet vault creator names our `["pm_resolver"]` PDA as the vault's resolver and calls
//!    `link` before anyone stakes: GPU index, day, strike, above or below.
//! 2. After embr posts that day, anyone calls `resolve`. The program reads the day's record from
//!    the embr GpuIndex, compares it with the strike, and signs pm-AMM's `resolve_bet_vault`.
//!
//! Trust: the outcome is computed on-chain from embr's index; no key picks it. The index itself is
//! posted by embr's CRE workflow or its standby keeper with an evidence hash over cloud list
//! prices: trust-minimized and publicly checkable, not trustless.
use anchor_lang::prelude::*;

pub mod error;
pub mod events;
pub mod gpu;
pub mod instructions;
pub mod state;

pub use instructions::*;

declare_id!("res6ZAEgHkdPp7ffkUaGnqS8qcKwxTEmBJ3Xo5YdmSZ");

// pm-AMM (sparkfun-labs/pm-amm, MIT), from its published IDL in idls/pm_amm.json.
// (its initialize_bet_vault takes 10 arguments, hence the clippy allow on the generated code)
#[allow(clippy::too_many_arguments)]
mod pm_amm_decl {
    use anchor_lang::prelude::*;
    declare_program!(pm_amm);
}
pub use pm_amm_decl::pm_amm;

#[program]
pub mod embr_resolve {
    use super::*;

    /// Record the question a bet vault asks of embr's index. Signed by the vault's authority,
    /// before any stake; the vault's resolver must already be the `["pm_resolver"]` PDA.
    pub fn link(ctx: Context<LinkBetVault>, day: u32, strike: u32, yes_if_above: bool) -> Result<()> {
        instructions::link::handle_link(ctx, day, strike, yes_if_above)
    }

    /// Permissionless: resolve a linked bet vault from embr's posted record of the day.
    pub fn resolve(ctx: Context<Resolve>) -> Result<()> {
        instructions::resolve::handle_resolve(ctx)
    }
}

#[cfg(test)]
mod tests {
    use crate::state::outcome_yes;

    #[test]
    fn equality_is_no_both_ways() {
        assert!(outcome_yes(2_010_000, 2_000_000, true));
        assert!(!outcome_yes(1_990_000, 2_000_000, true));
        assert!(!outcome_yes(2_000_000, 2_000_000, true));
        assert!(outcome_yes(1_990_000, 2_000_000, false));
        assert!(!outcome_yes(2_010_000, 2_000_000, false));
        assert!(!outcome_yes(2_000_000, 2_000_000, false));
    }
}
