use anchor_lang::prelude::*;

#[error_code]
pub enum ResolveError {
    #[msg("Not an embr GpuIndex account (owner, size, discriminator or address)")]
    NotGpuIndex,
    #[msg("The 96-day ring has moved past this day; the fix can no longer be read")]
    FixOverwritten,
    #[msg("The posted fix holds a value outside embr's index range")]
    BadFix,
    #[msg("Arithmetic overflow")]
    MathOverflow,
    #[msg("Only the bet vault's authority can link it")]
    NotVaultAuthority,
    #[msg("The bet vault's resolver is not the embr-resolve PDA [\"pm_resolver\"]")]
    ResolverNotOurs,
    #[msg("The bet vault already has stakes, launched or is refunding: link it before anyone commits")]
    VaultNotFresh,
    #[msg("The day is before the index's first day")]
    DayBeforeIndex,
    #[msg("The day is already posted: a forecast must be linked before its answer exists")]
    DayAlreadyPosted,
    #[msg("Strike outside embr's index range ($0.10 to $1,000 in micro-dollars)")]
    BadStrike,
    #[msg("The market must stop trading no later than the end of the day it asks about")]
    MarketOutlivesDay,
    #[msg("The vault's void grace ends before the fix is due (day end + index grace)")]
    VoidGraceTooShort,
    #[msg("This forecast is already resolved")]
    AlreadyResolved,
    #[msg("The bet vault's market is not launched")]
    NotLaunched,
    #[msg("embr has not posted this day yet")]
    NotPostedYet,
    #[msg("Market account is not the bet vault's market")]
    WrongMarket,
    #[msg("The index has not posted its first day yet: no carry_fix can force a fix until it does")]
    IndexNotStarted,
}
