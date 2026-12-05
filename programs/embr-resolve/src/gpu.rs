//! Read-only view of an embr `GpuIndex` account (docs/DESIGN.md section 4).
//!
//! embr-resolve does not link the embr crate into its program (no shared build features, no
//! coupling of the two .so files). It reads the zero-copy bytes at fixed offsets instead. The
//! tests build the account bytes from embr's own `GpuIndex` type, so any layout drift fails
//! them.
//!
//! Layout (repr C, 8-byte discriminator first, 5_608 bytes):
//!   8 epoch_ts i64 | 16 posters [Pubkey; 2] | 80 method_hash [u8; 32] | 112 gpu_id [u8; 8]
//!   | 120 label [u8; 16] | 136 day_secs u32 | 140 epoch_day u32 | 144 grace_secs u32
//!   | 148 first_day u32 | 152 first_value u32 | 156 next_day u32 | 160 last_value u32
//!   | 164 demo u8 | 165 has_first u8 | 166 bump u8 | 167 pad | 168 ring [Fix; 96] | reserved 64
//! Fix (56 bytes): 0 posted_ts i64 | 8 day u32 | 12 value u32 | 16 evidence_hash [u8; 32]
//!   | 48 status u8 | 49 flags u8 | 50 n u8 | 51 fresh u8 | 52 pad [u8; 4]
use anchor_lang::prelude::*;

use crate::error::ResolveError;

/// embr program (devnet and mainnet use the same id).
pub const EMBR_PROGRAM_ID: Pubkey = pubkey!("embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj");
/// sha256("account:GpuIndex")[..8]
pub const GPU_INDEX_DISCRIMINATOR: [u8; 8] = [47, 108, 216, 44, 173, 84, 198, 51];
pub const GPU_SEED: &[u8] = b"gpu";
pub const GPU_INDEX_LEN: usize = 5_608;
pub const RING: u32 = 96;
pub const FIX_LEN: usize = 56;
const RING_OFFSET: usize = 168;

/// Index value range of embr ($0.10 to $1,000 per GPU-hour, micro-dollars).
pub const P_MIN: u32 = 100_000;
pub const P_MAX: u32 = 1_000_000_000;

/// The header fields this program needs.
#[derive(Clone, Copy, Debug)]
pub struct GpuHeader {
    pub epoch_ts: i64,
    pub gpu_id: [u8; 8],
    pub day_secs: u32,
    pub epoch_day: u32,
    pub grace_secs: u32,
    pub first_day: u32,
    pub next_day: u32,
    pub has_first: bool,
    pub bump: u8,
}

/// One posted (or carried) day.
#[derive(Clone, Copy, Debug)]
pub struct FixView {
    pub day: u32,
    pub value: u32,
    pub evidence_hash: [u8; 32],
    pub status: u8,
    pub flags: u8,
    pub n: u8,
    pub fresh: u8,
    pub posted_ts: i64,
}

fn u32_at(d: &[u8], o: usize) -> u32 {
    u32::from_le_bytes(d[o..o + 4].try_into().unwrap())
}

fn i64_at(d: &[u8], o: usize) -> i64 {
    i64::from_le_bytes(d[o..o + 8].try_into().unwrap())
}

impl GpuHeader {
    /// Start of day `d` on this index's own clock (demo indexes run 600-second days).
    pub fn day_start(&self, d: u32) -> Result<i64> {
        let offset = (d as i64)
            .checked_sub(self.epoch_day as i64)
            .and_then(|x| x.checked_mul(self.day_secs as i64))
            .ok_or(ResolveError::MathOverflow)?;
        self.epoch_ts.checked_add(offset).ok_or_else(|| ResolveError::MathOverflow.into())
    }

    /// End of day `d` (= start of day d + 1): the moment the day's price is final.
    pub fn day_end(&self, d: u32) -> Result<i64> {
        self.day_start(d.checked_add(1).ok_or(ResolveError::MathOverflow)?)
    }
}

/// Checks that `acc` is a real embr GpuIndex (owner, size, discriminator, PDA) and returns its
/// header. Only embr can write an account it owns, and only embr's admin can create one.
pub fn load_header(acc: &AccountInfo) -> Result<GpuHeader> {
    require_keys_eq!(*acc.owner, EMBR_PROGRAM_ID, ResolveError::NotGpuIndex);
    let d = acc.try_borrow_data()?;
    require!(d.len() == GPU_INDEX_LEN, ResolveError::NotGpuIndex);
    require!(d[..8] == GPU_INDEX_DISCRIMINATOR, ResolveError::NotGpuIndex);
    let mut gpu_id = [0u8; 8];
    gpu_id.copy_from_slice(&d[112..120]);
    let h = GpuHeader {
        epoch_ts: i64_at(&d, 8),
        gpu_id,
        day_secs: u32_at(&d, 136),
        epoch_day: u32_at(&d, 140),
        grace_secs: u32_at(&d, 144),
        first_day: u32_at(&d, 148),
        next_day: u32_at(&d, 156),
        has_first: d[165] != 0,
        bump: d[166],
    };
    // Defense in depth: the address is embr's ["gpu", gpu_id] PDA with the stored bump.
    let expected = Pubkey::create_program_address(&[GPU_SEED, &h.gpu_id, &[h.bump]], &EMBR_PROGRAM_ID)
        .map_err(|_| error!(ResolveError::NotGpuIndex))?;
    require_keys_eq!(expected, acc.key(), ResolveError::NotGpuIndex);
    require!(h.day_secs > 0, ResolveError::NotGpuIndex);
    Ok(h)
}

/// The record of day `day`, if embr has written it: the ring slot must hold that exact day and
/// the index must have moved past it. A slot holding a later day means the 96-day ring wrapped
/// over it (`FixOverwritten`); an older day means not posted yet (`None`).
pub fn read_fix(acc: &AccountInfo, h: &GpuHeader, day: u32) -> Result<Option<FixView>> {
    if !h.has_first || day < h.first_day || day >= h.next_day {
        return Ok(None);
    }
    let d = acc.try_borrow_data()?;
    let o = RING_OFFSET + (day % RING) as usize * FIX_LEN;
    let slot_day = u32_at(&d, o + 8);
    if slot_day > day {
        return err!(ResolveError::FixOverwritten);
    }
    if slot_day != day {
        return Ok(None);
    }
    let mut evidence_hash = [0u8; 32];
    evidence_hash.copy_from_slice(&d[o + 16..o + 48]);
    let f = FixView {
        posted_ts: i64_at(&d, o),
        day: slot_day,
        value: u32_at(&d, o + 12),
        evidence_hash,
        status: d[o + 48],
        flags: d[o + 49],
        n: d[o + 50],
        fresh: d[o + 51],
    };
    // Every embr record (posted or carried) holds a value inside the index range.
    require!((P_MIN..=P_MAX).contains(&f.value), ResolveError::BadFix);
    Ok(Some(f))
}
