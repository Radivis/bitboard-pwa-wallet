#![cfg(not(target_arch = "wasm32"))]

mod common;

use bdk_wallet::chain::Merge;
use bitcoin_codex_crypto::types::{AddressType, BitcoinNetwork};
use bitcoin_codex_crypto::wallet;
use bitcoin_codex_crypto::wallet_session::WalletSession;
use common::wallet_fixtures::TEST_MNEMONIC_12;

fn reloaded_total_sats(
    network: BitcoinNetwork,
    address_type: AddressType,
    amount_sats: u64,
) -> u64 {
    let (created, mut funded_wallet, initial_changeset) =
        wallet::create_wallet_from_mnemonic(TEST_MNEMONIC_12, network, address_type, 0)
            .expect("wallet creates");
    bitcoin_codex_crypto::synthetic_confirmed_receive::stage_synthetic_confirmed_receive(
        &mut funded_wallet,
        amount_sats,
    )
    .expect("synthetic receive stages");

    let mut changeset = initial_changeset;
    if let Some(staged_changeset) = funded_wallet.take_staged() {
        changeset.merge(staged_changeset);
    }
    let changeset_json = wallet::serialize_changeset(&changeset).expect("changeset serializes");

    let session = WalletSession::open(
        &created.external_descriptor,
        &created.internal_descriptor,
        network,
        &changeset_json,
        false,
    )
    .expect("funded changeset reloads");
    let balance = session.get_balance();
    assert_eq!(balance.confirmed_sats, amount_sats);
    assert_eq!(balance.untrusted_pending_sats, 0);
    balance.total_sats
}

#[test]
fn mainnet_taproot_synthetic_receive_reloads_as_confirmed_total() {
    assert_eq!(
        reloaded_total_sats(BitcoinNetwork::Bitcoin, AddressType::Taproot, 100_000),
        100_000
    );
}

#[test]
fn mainnet_segwit_synthetic_receive_reloads_as_confirmed_total() {
    assert_eq!(
        reloaded_total_sats(BitcoinNetwork::Bitcoin, AddressType::Segwit, 60_000),
        60_000
    );
}

#[test]
fn mutinynet_taproot_synthetic_receive_reloads_as_confirmed_total() {
    assert_eq!(
        reloaded_total_sats(BitcoinNetwork::Mutinynet, AddressType::Taproot, 200_000),
        200_000
    );
}

#[test]
fn synthetic_receive_rejects_a_zero_amount() {
    let mut wallet =
        common::wallet_fixtures::create_test_wallet(BitcoinNetwork::Bitcoin, AddressType::Taproot);
    let error =
        bitcoin_codex_crypto::synthetic_confirmed_receive::stage_synthetic_confirmed_receive(
            &mut wallet,
            0,
        )
        .expect_err("zero amount is rejected");
    let message = error.to_string();
    assert!(
        message.contains("positive"),
        "expected a positive-amount error, got {message}"
    );
}
