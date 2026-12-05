use anchor_lang::prelude::*;

/// Program errors, in docs/DESIGN.md section 7 order (codes start at 6000 and never move).
/// Errors added after the DESIGN list go at the END so existing codes stay stable.
#[error_code]
pub enum EmbrError {
    #[msg("Only the admin can do this")]
    NotAdmin,
    #[msg("Signer is not a poster of this index")]
    NotPoster,
    #[msg("Signer is not the configured CRE forwarder")]
    NotForwarder,
    #[msg("Report metadata does not match the configured workflow")]
    BadWorkflow,
    #[msg("Report could not be decoded or does not match this index")]
    BadReport,
    #[msg("Day is not the next day of this index")]
    DayNotNext,
    #[msg("Day has not ended yet")]
    DayNotEnded,
    #[msg("Wrong number of values (1 to 16)")]
    BadValueCount,
    #[msg("Value is not on the $0.01 tick")]
    ValueOffTick,
    #[msg("Value is outside the allowed range")]
    ValueOutOfRange,
    #[msg("Grace period is not over yet")]
    GraceNotOver,
    #[msg("This month cannot be listed now")]
    NotListable,
    #[msg("Anchor days for the band are missing")]
    AnchorsMissing,
    #[msg("Index starts after this month")]
    IndexStartsAfterMonth,
    #[msg("Band is invalid (need GRID <= floor < cap)")]
    BadBand,
    #[msg("Mint does not match or has the wrong settings")]
    BadMint,
    #[msg("Phoenix market does not match this series")]
    BadMarket,
    #[msg("Amount is not a multiple of LOT")]
    NotLot,
    #[msg("Amount is not a multiple of TRADE_LOT")]
    NotTradeLot,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Amount is too large")]
    AmountTooLarge,
    #[msg("Month is final")]
    MonthFinal,
    #[msg("Month is not final yet")]
    MonthNotFinal,
    #[msg("Signer is not the owner")]
    NotOwner,
    #[msg("Position is closed")]
    PositionClosed,
    #[msg("Position is still open")]
    PositionOpen,
    #[msg("Insufficient funds")]
    InsufficientFunds,
    #[msg("Intent has expired")]
    IntentExpired,
    #[msg("Intent has not expired yet")]
    IntentNotExpired,
    #[msg("Intent trigger condition is not met")]
    IntentNotTriggered,
    #[msg("Newest fix is older than the intent")]
    FixTooOld,
    #[msg("Order was not completely filled")]
    FillIncomplete,
    #[msg("Price is above the maximum")]
    PriceAboveMax,
    /// Unused since revoke_allowance closes the account; kept so later codes do not move.
    #[msg("Allowance is revoked")]
    AllowanceRevoked,
    #[msg("Allowance has expired")]
    AllowanceExpired,
    #[msg("Trade exceeds the cap per trade")]
    CapExceeded,
    #[msg("Too many trades today")]
    TradesPerDayExceeded,
    #[msg("Escrow is too small")]
    EscrowShort,
    #[msg("Approval has expired")]
    ApprovalExpired,
    #[msg("Faucet cooldown is active")]
    FaucetCooldown,
    #[msg("Faucet cap reached")]
    FaucetCapReached,
    #[msg("Math overflow")]
    MathOverflow,
    // ---- added by the skeleton (not in DESIGN 7), append-only ----
    #[msg("Signer is not a faucet operator")]
    NotFaucetOperator,
    #[msg("Invalid parameter")]
    BadParams,
    #[msg("Account does not match the expected address or owner")]
    BadAccount,
    #[msg("Side must be 0 (LONG) or 1 (SHORT)")]
    BadSide,
    /// Unused since approvals are closed on execution; kept so later codes do not move.
    #[msg("Approval is not pending")]
    ApprovalNotPending,
    #[msg("Not implemented yet")]
    NotImplemented,
    // ---- added with interface v0 final (Dec 5), append-only ----
    #[msg("held_mask has bits set beyond the number of values")]
    BadHeldMask,
    #[msg("The configured CRE transmitter did not sign this transaction")]
    WrongTransmitter,
    #[msg("Signer is not the program's upgrade authority")]
    NotUpgradeAuthority,
    #[msg("Approval has not expired yet")]
    ApprovalNotExpired,
    #[msg("Day or month is not a valid calendar date")]
    BadDate,
}

/// Maps an embr-math error to the program error of the same name. `BadDate` has its own code;
/// call sites where it means "this month cannot be listed" map it to `NotListable` themselves.
impl From<embr_math::MathError> for EmbrError {
    fn from(e: embr_math::MathError) -> Self {
        use embr_math::MathError as M;
        match e {
            M::MathOverflow => EmbrError::MathOverflow,
            M::BadDate => EmbrError::BadDate,
            M::BadBand => EmbrError::BadBand,
            M::BadValueCount => EmbrError::BadValueCount,
            M::ValueOffTick => EmbrError::ValueOffTick,
            M::ValueOutOfRange => EmbrError::ValueOutOfRange,
            M::MonthFinal => EmbrError::MonthFinal,
            M::MonthNotFinal => EmbrError::MonthNotFinal,
            M::ZeroAmount => EmbrError::ZeroAmount,
            M::AmountTooLarge => EmbrError::AmountTooLarge,
            M::NotLot => EmbrError::NotLot,
            M::NotTradeLot => EmbrError::NotTradeLot,
        }
    }
}

/// `?`-friendly conversion of embr-math results into program results.
pub trait MathResultExt<T> {
    fn embr(self) -> Result<T>;
}

impl<T> MathResultExt<T> for embr_math::Result<T> {
    fn embr(self) -> Result<T> {
        self.map_err(|e| error!(EmbrError::from(e)))
    }
}
