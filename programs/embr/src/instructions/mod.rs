//! Instruction handlers and their Accounts structs, one file per area.
pub mod admin;
pub mod faucet;
pub mod index;
pub mod series;
pub mod trading;

pub use admin::*;
pub use faucet::*;
pub use index::*;
pub use series::*;
pub use trading::*;
