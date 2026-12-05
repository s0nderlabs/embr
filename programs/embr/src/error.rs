use anchor_lang::prelude::*;

/// Program errors. The full list is in docs/DESIGN.md section 7 and lands with the P1 skeleton.
#[error_code]
pub enum EmbrError {
    #[msg("Only the admin can do this")]
    NotAdmin,
}
