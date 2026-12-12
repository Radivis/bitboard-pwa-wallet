#![cfg(not(target_arch = "wasm32"))]

mod common;

use bdk_wallet::chain::BlockId;
use bdk_wallet::{KeychainKind, Update};
use bitcoin::hashes::Hash;
use bitcoin::{BlockHash, Network};
use bitcoin_codex_crypto::descriptors;
use bitcoin_codex_crypto::types::{AddressType, BitcoinNetwork};
use bitcoin_codex_crypto::wallet;
use common::wallet_fixtures::{
    DEFAULT_ADDRESS_TYPE, DEFAULT_NETWORK, create_test_wallet, descriptors_for_test,
};
use rstest::rstest;

// --- Balance tests ---

#[test]
fn get_balance_returns_zero_for_new_wallet() {
    let wallet = create_test_wallet(DEFAULT_NETWORK, DEFAULT_ADDRESS_TYPE);
    let balance = wallet::get_balance(&wallet);
    assert_eq!(balance.confirmed_sats, 0);
    assert_eq!(balance.trusted_pending_sats, 0);
    assert_eq!(balance.untrusted_pending_sats, 0);
    assert_eq!(balance.immature_sats, 0);
    assert_eq!(balance.total_sats, 0);
}

#[test]
fn local_chain_tip_height_follows_applied_chain_updates() {
    let mut wallet = create_test_wallet(DEFAULT_NETWORK, DEFAULT_ADDRESS_TYPE);
    assert_eq!(wallet::local_chain_tip_height(&wallet), 0);

    let mut chain = wallet.local_chain().tip();
    for height in 1..=3u32 {
        chain = chain.insert(BlockId {
            height,
            hash: BlockHash::from_byte_array([height as u8; 32]),
        });
    }
    wallet
        .apply_update(Update {
            chain: Some(chain),
            ..Default::default()
        })
        .expect("chain update must connect to genesis");

    assert_eq!(wallet::local_chain_tip_height(&wallet), 3);
}

// --- Address type tests ---

#[rstest]
#[case(AddressType::Taproot, "tb1p")]
#[case(AddressType::Segwit, "tb1q")]
fn create_wallet_generates_valid_first_address(
    #[case] address_type: AddressType,
    #[case] expected_prefix: &str,
) {
    let mut wallet = create_test_wallet(DEFAULT_NETWORK, address_type);
    let address = wallet::get_new_address(&mut wallet);
    assert!(
        address.starts_with(expected_prefix),
        "Address '{}' should start with '{}' for {:?} on {:?}",
        address,
        expected_prefix,
        address_type,
        DEFAULT_NETWORK,
    );
}

// --- Network tests ---

#[rstest]
#[case(BitcoinNetwork::Bitcoin, "bc1p")]
#[case(BitcoinNetwork::Testnet, "tb1p")]
#[case(BitcoinNetwork::Signet, "tb1p")]
#[case(BitcoinNetwork::Mutinynet, "tb1p")]
#[case(BitcoinNetwork::Regtest, "bcrt1p")]
fn wallet_creation_works_for_all_networks(
    #[case] network: BitcoinNetwork,
    #[case] expected_prefix: &str,
) {
    let mut wallet = create_test_wallet(network, AddressType::Taproot);
    let address = wallet::get_new_address(&mut wallet);
    assert!(
        address.starts_with(expected_prefix),
        "Address '{}' should start with '{}' on {:?}",
        address,
        expected_prefix,
        network,
    );
}

// --- Address index tests ---

#[test]
fn get_new_address_increments_index() {
    let mut wallet = create_test_wallet(DEFAULT_NETWORK, DEFAULT_ADDRESS_TYPE);
    let addr1 = wallet::get_new_address(&mut wallet);
    let addr2 = wallet::get_new_address(&mut wallet);
    let addr3 = wallet::get_new_address(&mut wallet);
    assert_ne!(addr1, addr2, "Consecutive addresses must differ");
    assert_ne!(addr2, addr3, "Consecutive addresses must differ");
    assert_ne!(addr1, addr3, "All three addresses must be unique");
}

#[test]
fn incremental_sync_request_includes_peeked_address_before_any_reveal() {
    let mut wallet = create_test_wallet(BitcoinNetwork::Regtest, AddressType::Segwit);
    let displayed = wallet::get_current_address(&wallet);
    assert_eq!(
        wallet.derivation_index(KeychainKind::External),
        None,
        "a fresh wallet has not revealed an external address"
    );

    let peeked_script = wallet
        .peek_address(KeychainKind::External, 0)
        .address
        .script_pubkey();
    let mut unrevealed_request = wallet.start_sync_with_revealed_spks().build();
    let unrevealed_scripts: Vec<_> = unrevealed_request
        .iter_spks_with_expected_txids()
        .map(|item| item.spk)
        .collect();
    assert!(
        !unrevealed_scripts.contains(&peeked_script),
        "revealed-only sync does not watch a peeked index 0"
    );

    let mut request = wallet::start_incremental_sync_request(&mut wallet, 1_700_000_000);
    let scripts: Vec<_> = request
        .iter_spks_with_expected_txids()
        .map(|item| item.spk)
        .collect();
    assert!(
        scripts.contains(&peeked_script),
        "incremental sync must watch the address the receive screen already shows"
    );
    assert_eq!(
        wallet
            .peek_address(KeychainKind::External, 0)
            .address
            .to_string(),
        displayed
    );
    assert_eq!(wallet.derivation_index(KeychainKind::External), Some(0));

    let _second = wallet::start_incremental_sync_request(&mut wallet, 1_700_000_001);
    assert_eq!(
        wallet.derivation_index(KeychainKind::External),
        Some(0),
        "a later incremental sync must not burn the next address"
    );
}

#[test]
fn get_current_address_returns_last_revealed_without_incrementing() {
    let mut wallet = create_test_wallet(DEFAULT_NETWORK, DEFAULT_ADDRESS_TYPE);
    let addr1 = wallet::get_new_address(&mut wallet);
    let current = wallet::get_current_address(&wallet);
    assert_eq!(
        addr1, current,
        "get_current_address must match last revealed"
    );
    let addr2 = wallet::get_new_address(&mut wallet);
    let current_again = wallet::get_current_address(&wallet);
    assert_eq!(
        addr2, current_again,
        "get_current_address must match new last revealed"
    );
    assert_ne!(addr1, addr2);
}

// --- ChangeSet serialization tests ---

#[test]
fn create_wallet_returns_serializable_changeset() {
    let mut wallet = create_test_wallet(DEFAULT_NETWORK, DEFAULT_ADDRESS_TYPE);

    let changeset = wallet.take_staged();
    assert!(
        changeset.is_some(),
        "New wallet must have a staged changeset"
    );

    let changeset = changeset.unwrap();
    let json = wallet::serialize_changeset(&changeset).expect("Changeset should serialize to JSON");
    assert!(!json.is_empty());

    let round_tripped =
        wallet::deserialize_changeset(&json).expect("JSON should deserialize back to ChangeSet");
    let json2 = wallet::serialize_changeset(&round_tripped)
        .expect("Round-tripped changeset should serialize");
    assert_eq!(json, json2, "ChangeSet JSON round-trip must be lossless");
}

// --- Wallet loading tests ---

#[test]
fn private_descriptor_changeset_loads_under_public_descriptors() {
    let pair = descriptors_for_test(DEFAULT_NETWORK, DEFAULT_ADDRESS_TYPE);
    let mut private_wallet = wallet::create_wallet(
        &pair.external_descriptor,
        &pair.internal_descriptor,
        DEFAULT_NETWORK,
    )
    .expect("private wallet creation should succeed");
    let first_address = private_wallet
        .peek_address(KeychainKind::External, 0)
        .address
        .to_string();
    let changeset = private_wallet
        .take_staged()
        .expect("new wallet must stage a changeset");

    let public_external =
        descriptors::public_descriptor_from_private(&pair.external_descriptor).unwrap();
    let public_internal =
        descriptors::public_descriptor_from_private(&pair.internal_descriptor).unwrap();
    let loaded_wallet = wallet::load_wallet(
        &public_external,
        &public_internal,
        DEFAULT_NETWORK,
        changeset,
    )
    .expect("a changeset from private descriptors must load under the public strings");

    assert_eq!(
        loaded_wallet
            .peek_address(KeychainKind::External, 0)
            .address
            .to_string(),
        first_address,
    );
    assert!(
        loaded_wallet
            .get_signers(KeychainKind::External)
            .signers()
            .is_empty(),
        "loading public descriptors must not install signers"
    );
}

fn wallet_has_no_signers(wallet: &bdk_wallet::Wallet) -> bool {
    wallet
        .get_signers(KeychainKind::External)
        .signers()
        .is_empty()
        && wallet
            .get_signers(KeychainKind::Internal)
            .signers()
            .is_empty()
}

#[test]
fn create_wallet_result_carries_no_extended_private_key() {
    use common::wallet_fixtures::{DEFAULT_ACCOUNT_ID, TEST_MNEMONIC_12};

    let (result, _wallet, _changeset) = wallet::create_wallet_from_mnemonic(
        TEST_MNEMONIC_12,
        DEFAULT_NETWORK,
        DEFAULT_ADDRESS_TYPE,
        DEFAULT_ACCOUNT_ID,
    )
    .expect("create wallet from mnemonic");
    assert!(
        !result.external_descriptor.contains("prv"),
        "create_wallet must return a public external descriptor, got {}",
        result.external_descriptor
    );
    assert!(
        !result.internal_descriptor.contains("prv"),
        "create_wallet must return a public internal descriptor, got {}",
        result.internal_descriptor
    );
    assert!(
        wallet_has_no_signers(&_wallet),
        "the wallet created for persistence must be watch-only"
    );
}

#[test]
fn load_wallet_from_changeset_restores_state() {
    let pair = descriptors_for_test(DEFAULT_NETWORK, DEFAULT_ADDRESS_TYPE);
    let mut wallet = wallet::create_wallet(
        &pair.external_descriptor,
        &pair.internal_descriptor,
        DEFAULT_NETWORK,
    )
    .expect("Wallet creation should succeed");

    let first_address = wallet
        .peek_address(KeychainKind::External, 0)
        .address
        .to_string();
    let changeset = wallet.take_staged().expect("Must have initial changeset");

    let loaded_wallet = wallet::load_wallet(
        &pair.external_descriptor,
        &pair.internal_descriptor,
        DEFAULT_NETWORK,
        changeset,
    )
    .expect("Loading wallet from changeset should succeed");

    let loaded_address = loaded_wallet
        .peek_address(KeychainKind::External, 0)
        .address
        .to_string();

    assert_eq!(
        first_address, loaded_address,
        "Loaded wallet must produce the same first address"
    );
}

#[test]
fn changeset_round_trip_preserves_address_index() {
    let pair = descriptors_for_test(DEFAULT_NETWORK, DEFAULT_ADDRESS_TYPE);
    let mut wallet = wallet::create_wallet(
        &pair.external_descriptor,
        &pair.internal_descriptor,
        DEFAULT_NETWORK,
    )
    .expect("Wallet creation should succeed");

    wallet::get_new_address(&mut wallet);
    wallet::get_new_address(&mut wallet);
    let third_address = wallet::get_new_address(&mut wallet);

    let changeset = wallet
        .take_staged()
        .expect("Must have staged changeset after revealing addresses");
    let json = wallet::serialize_changeset(&changeset).expect("Serialization should succeed");
    let deserialized =
        wallet::deserialize_changeset(&json).expect("Deserialization should succeed");

    let mut loaded = wallet::load_wallet(
        &pair.external_descriptor,
        &pair.internal_descriptor,
        DEFAULT_NETWORK,
        deserialized,
    )
    .expect("Loading should succeed");

    let next_address = wallet::get_new_address(&mut loaded);
    assert_ne!(
        next_address, third_address,
        "Loaded wallet's next address must be beyond the previously revealed ones"
    );
}

// --- Determinism tests ---

#[test]
fn same_descriptors_produce_same_wallet() {
    let pair = descriptors_for_test(DEFAULT_NETWORK, DEFAULT_ADDRESS_TYPE);
    let wallet1 = wallet::create_wallet(
        &pair.external_descriptor,
        &pair.internal_descriptor,
        DEFAULT_NETWORK,
    )
    .expect("First wallet creation should succeed");
    let wallet2 = wallet::create_wallet(
        &pair.external_descriptor,
        &pair.internal_descriptor,
        DEFAULT_NETWORK,
    )
    .expect("Second wallet creation should succeed");

    let addr1 = wallet1
        .peek_address(KeychainKind::External, 0)
        .address
        .to_string();
    let addr2 = wallet2
        .peek_address(KeychainKind::External, 0)
        .address
        .to_string();
    assert_eq!(
        addr1, addr2,
        "Same descriptors must produce the same first address"
    );
}

#[test]
fn load_wallet_rejects_a_testnet3_changeset_for_the_testnet_slot() {
    let pair = descriptors_for_test(BitcoinNetwork::Testnet, DEFAULT_ADDRESS_TYPE);
    let mut testnet3_wallet = wallet::create_wallet_with_bdk_network(
        &pair.external_descriptor,
        &pair.internal_descriptor,
        Network::Testnet,
    )
    .expect("testnet3 wallet");
    let changeset = testnet3_wallet.take_staged().expect("initial changeset");

    let error = wallet::load_wallet(
        &pair.external_descriptor,
        &pair.internal_descriptor,
        BitcoinNetwork::Testnet,
        changeset,
    )
    .expect_err("testnet3 chain is discarded");

    let message = error.to_string();
    assert!(message.contains("Network mismatch"), "{message}");
    assert!(message.contains("testnet3"), "{message}");
}

#[test]
fn load_wallet_keeps_a_testnet4_changeset() {
    let pair = descriptors_for_test(BitcoinNetwork::Testnet, DEFAULT_ADDRESS_TYPE);
    let mut testnet4_wallet = wallet::create_wallet(
        &pair.external_descriptor,
        &pair.internal_descriptor,
        BitcoinNetwork::Testnet,
    )
    .expect("testnet4 wallet");
    let changeset = testnet4_wallet.take_staged().expect("initial changeset");

    wallet::load_wallet(
        &pair.external_descriptor,
        &pair.internal_descriptor,
        BitcoinNetwork::Testnet,
        changeset,
    )
    .expect("testnet4 chain still loads");
}

// --- Error case tests ---

#[test]
fn invalid_changeset_json_returns_error() {
    let result = wallet::deserialize_changeset("this is not valid json {{{");
    assert!(result.is_err(), "Garbage JSON must return an error");
}

#[test]
fn invalid_descriptor_returns_error() {
    let result = wallet::create_wallet(
        "not-a-real-descriptor",
        "also-not-a-descriptor",
        DEFAULT_NETWORK,
    );
    assert!(
        result.is_err(),
        "Invalid descriptor strings must return an error"
    );
}
