//! on_report end to end through Chainlink's REAL CRE mock forwarder binary (the program that
//! `cre workflow simulate --broadcast` calls on devnet), the same way the P1 prototype proved it
//! (docs/CRE.md). The forwarder `report` instruction is built byte for byte like the CRE Solana
//! write capability builds it (tests/common/cre.rs), so this proves the CPI shape
//! embr::on_report receives.
//!
//! Refusals of a stranger transmitter, another workflow, a fake forwarder state and a direct
//! call live in tests/test_failures.rs; this file covers delivery and the config rules.
//!
//! Needs the third-party binary dumped by prototypes/cre-receiver/scripts/fetch-fixtures.sh
//! (git-ignored). Without it the tests print SKIP and pass; set EMBR_REQUIRE_CRE_FIXTURE=1 to make
//! a missing binary fail instead.
mod common;

use {
    anchor_lang::solana_program::pubkey::Pubkey,
    common::{
        cre::{forwarder_authority, CreWorld, MOCK_STATE, WF_NAME, WF_OWNER},
        world::assert_code,
        *,
    },
    embr::{constants::*, error::EmbrError, events::FixPosted},
    solana_keypair::Keypair,
    solana_signer::Signer,
};

/// Delivers a report for `day` through the configured forwarder state and workflow.
fn deliver(c: &mut CreWorld, t: &Keypair, day: u32, values: Vec<u32>, held_mask: u16) -> Result<Vec<String>, String> {
    let payload = c.report(day, values, held_mask);
    c.deliver(t, WF_OWNER, WF_NAME, &payload)
}

#[test]
fn mock_forwarder_delivers_a_fix() {
    let Some(mut c) = CreWorld::new() else { return };
    let (day, gpu) = (c.day, c.gpu);
    let t = c.transmitter.insecure_clone();
    // Day not ended yet.
    assert_code(deliver(&mut c, &t, day, vec![5_560_000], 0), EmbrError::DayNotEnded);
    c.env.set_time(c.clock.day_start(day + 1) + 600);
    // 6 values, 2 HELD -> fresh 4 -> DEGRADED.
    let logs = deliver(&mut c, &t, day, vec![5_560_000, 5_570_000, 5_550_000, 5_560_000, 5_600_000, 5_540_000], 0b11_0000).unwrap();
    let ev = events::<FixPosted>(&logs);
    assert_eq!(ev.len(), 1);
    let f = c.env.gpu_index(&gpu).ring[day as usize % RING];
    assert_eq!((f.day, f.value, f.flags, f.n, f.fresh, f.status), (day, 5_560_000, FLAG_CRE, 6, 4, FIX_DEGRADED));
    assert_eq!((ev[0].fresh, ev[0].held_mask), (4, 0b11_0000));
    let rx = events::<embr::events::CreReportReceived>(&logs);
    assert_eq!(rx.len(), 1);
    assert_eq!((rx[0].gpu, rx[0].forwarder_state, rx[0].report.day, rx[0].report.held_mask), (gpu, MOCK_STATE, day, 0b11_0000));
    // Replay of the same day through the mock forwarder (no replay guard there) is refused.
    assert_code(deliver(&mut c, &t, day, vec![5_560_000], 0), EmbrError::DayNotNext);
    // Wrong gpu id, bad held mask, trailing bytes.
    c.env.set_time(c.clock.day_start(day + 2) + 600);
    let mut other = c.report(day + 1, vec![5_560_000], 0);
    other[0] = b'X';
    assert_code(c.deliver(&t, WF_OWNER, WF_NAME, &other), EmbrError::BadReport);
    assert_code(deliver(&mut c, &t, day + 1, vec![5_560_000; 2], 0b100), EmbrError::BadHeldMask);
    let mut trailing = c.report(day + 1, vec![5_560_000], 0);
    trailing.push(0);
    assert_code(c.deliver(&t, WF_OWNER, WF_NAME, &trailing), EmbrError::BadReport);
    deliver(&mut c, &t, day + 1, vec![5_560_000; 5], 0).unwrap();
    assert_eq!(c.env.gpu_index(&gpu).ring[(day + 1) as usize % RING].status, FIX_FULL);
}

#[test]
fn cre_config_fails_closed() {
    // set_roles refuses a mock forwarder without a transmitter pin, and any forwarder without a
    // workflow owner; the Keystone forwarder (DON signatures) may run without a pin.
    let Some(mut c) = CreWorld::new() else { return };
    let admin = c.env.admin.insecure_clone();
    let pin = c.transmitter.pubkey();
    let auth = forwarder_authority(&MOCK_STATE);
    let ix = c.env.set_roles_ix(&admin.pubkey(), auth, Pubkey::default(), WF_OWNER, WF_NAME);
    assert_code(c.env.send(&[ix], &[&admin]), EmbrError::BadParams);
    let ix = c.env.set_roles_ix(&admin.pubkey(), auth, pin, [0; 20], [0; 10]);
    assert_code(c.env.send(&[ix], &[&admin]), EmbrError::BadParams);
    let ix = c.env.set_roles_ix(&admin.pubkey(), auth, pin, [0; 20], WF_NAME);
    assert_code(c.env.send(&[ix], &[&admin]), EmbrError::BadParams);
    let keystone = embr::instructions::index::KEYSTONE_AUTHORITY_DEVNET;
    let ix = c.env.set_roles_ix(&admin.pubkey(), keystone, Pubkey::default(), WF_OWNER, WF_NAME);
    c.env.send(&[ix], &[&admin]).unwrap();
    // With the CRE forwarder switched off entirely, on_report is refused at the account check.
    let ix = c.env.set_roles_ix(&admin.pubkey(), Pubkey::default(), Pubkey::default(), [0; 20], [0; 10]);
    c.env.send(&[ix], &[&admin]).unwrap();
    c.env.set_time(c.clock.day_start(c.day + 1) + 600);
    let t = c.transmitter.insecure_clone();
    let day = c.day;
    assert_code(deliver(&mut c, &t, day, vec![5_560_000], 0), EmbrError::NotForwarder);
}

/// With only the workflow owner configured (name all zero), any workflow name of that owner
/// passes. (A wrong owner or, when set, a wrong name: test_failures.)
#[test]
fn workflow_name_is_optional_when_only_the_owner_is_set() {
    let Some(mut c) = CreWorld::with_workflow(WF_OWNER, [0; 10]) else { return };
    c.env.set_time(c.clock.day_start(c.day + 1) + 600);
    let t = c.transmitter.insecure_clone();
    let payload = c.report(c.day, vec![5_560_000], 0);
    c.deliver(&t, WF_OWNER, *b"0000000000", &payload).unwrap();
    assert_eq!(c.env.gpu_index(&c.gpu).last_value, 5_560_000);
}
