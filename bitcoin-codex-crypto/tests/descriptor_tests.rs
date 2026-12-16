#![cfg(not(target_arch = "wasm32"))]

mod common;

use bitcoin_codex_crypto::descriptors;
use bitcoin_codex_crypto::types::{AddressType, BitcoinNetwork};
use common::wallet_fixtures::{DEFAULT_ACCOUNT_ID, TEST_MNEMONIC_12, TEST_MNEMONIC_24};
use rstest::rstest;

#[test]
fn mixed_case_mnemonic_derives_the_same_descriptors_as_lowercase() {
    let lowercase_pair = descriptors::derive_descriptors(
        TEST_MNEMONIC_12,
        BitcoinNetwork::Signet,
        AddressType::Taproot,
        DEFAULT_ACCOUNT_ID,
    )
    .unwrap();
    let uppercase_pair = descriptors::derive_descriptors(
        &TEST_MNEMONIC_12.to_uppercase(),
        BitcoinNetwork::Signet,
        AddressType::Taproot,
        DEFAULT_ACCOUNT_ID,
    )
    .unwrap();
    assert_eq!(lowercase_pair, uppercase_pair);
}

// --- Descriptor type tests ---

#[rstest]
#[case(AddressType::Taproot, "tr(")]
#[case(AddressType::Segwit, "wpkh(")]
fn derive_descriptors_produces_correct_type(
    #[case] address_type: AddressType,
    #[case] expected_prefix: &str,
) {
    let pair = descriptors::derive_descriptors(
        TEST_MNEMONIC_12,
        BitcoinNetwork::Signet,
        address_type,
        DEFAULT_ACCOUNT_ID,
    )
    .unwrap();
    assert!(
        pair.external_descriptor.starts_with(expected_prefix),
        "External descriptor '{}' should start with '{}'",
        pair.external_descriptor,
        expected_prefix,
    );
    assert!(
        pair.internal_descriptor.starts_with(expected_prefix),
        "Internal descriptor '{}' should start with '{}'",
        pair.internal_descriptor,
        expected_prefix,
    );
}

// --- Network tests ---

#[rstest]
#[case(BitcoinNetwork::Bitcoin)]
#[case(BitcoinNetwork::Testnet)]
#[case(BitcoinNetwork::Signet)]
#[case(BitcoinNetwork::Regtest)]
fn derive_descriptors_works_for_all_networks(#[case] network: BitcoinNetwork) {
    let pair = descriptors::derive_descriptors(
        TEST_MNEMONIC_12,
        network,
        AddressType::Taproot,
        DEFAULT_ACCOUNT_ID,
    )
    .unwrap();
    assert!(!pair.external_descriptor.is_empty());
    assert!(!pair.internal_descriptor.is_empty());
}

// --- Determinism tests ---

#[test]
fn same_mnemonic_produces_same_descriptors() {
    let pair1 = descriptors::derive_descriptors(
        TEST_MNEMONIC_12,
        BitcoinNetwork::Signet,
        AddressType::Taproot,
        DEFAULT_ACCOUNT_ID,
    )
    .unwrap();
    let pair2 = descriptors::derive_descriptors(
        TEST_MNEMONIC_12,
        BitcoinNetwork::Signet,
        AddressType::Taproot,
        DEFAULT_ACCOUNT_ID,
    )
    .unwrap();
    assert_eq!(pair1, pair2);
}

#[test]
fn different_mnemonics_produce_different_descriptors() {
    let pair1 = descriptors::derive_descriptors(
        TEST_MNEMONIC_12,
        BitcoinNetwork::Signet,
        AddressType::Taproot,
        DEFAULT_ACCOUNT_ID,
    )
    .unwrap();
    let pair2 = descriptors::derive_descriptors(
        TEST_MNEMONIC_24,
        BitcoinNetwork::Signet,
        AddressType::Taproot,
        DEFAULT_ACCOUNT_ID,
    )
    .unwrap();
    assert_ne!(pair1, pair2);
}

#[test]
fn different_address_types_produce_different_descriptors() {
    let taproot = descriptors::derive_descriptors(
        TEST_MNEMONIC_12,
        BitcoinNetwork::Signet,
        AddressType::Taproot,
        DEFAULT_ACCOUNT_ID,
    )
    .unwrap();
    let segwit = descriptors::derive_descriptors(
        TEST_MNEMONIC_12,
        BitcoinNetwork::Signet,
        AddressType::Segwit,
        DEFAULT_ACCOUNT_ID,
    )
    .unwrap();
    assert_ne!(taproot, segwit);
}

#[test]
fn different_networks_produce_different_descriptors() {
    let mainnet = descriptors::derive_descriptors(
        TEST_MNEMONIC_12,
        BitcoinNetwork::Bitcoin,
        AddressType::Taproot,
        DEFAULT_ACCOUNT_ID,
    )
    .unwrap();
    let signet = descriptors::derive_descriptors(
        TEST_MNEMONIC_12,
        BitcoinNetwork::Signet,
        AddressType::Taproot,
        DEFAULT_ACCOUNT_ID,
    )
    .unwrap();
    assert_ne!(mainnet, signet);
}

// --- Descriptor structure tests ---

#[test]
fn external_and_internal_descriptors_are_different() {
    let pair = descriptors::derive_descriptors(
        TEST_MNEMONIC_12,
        BitcoinNetwork::Signet,
        AddressType::Taproot,
        DEFAULT_ACCOUNT_ID,
    )
    .unwrap();
    assert_ne!(
        pair.external_descriptor, pair.internal_descriptor,
        "External and internal descriptors must differ"
    );
}

#[test]
fn descriptors_contain_wildcard_derivation() {
    let pair = descriptors::derive_descriptors(
        TEST_MNEMONIC_12,
        BitcoinNetwork::Signet,
        AddressType::Taproot,
        DEFAULT_ACCOUNT_ID,
    )
    .unwrap();
    assert!(
        pair.external_descriptor.contains("/*"),
        "External descriptor should contain wildcard derivation path"
    );
    assert!(
        pair.internal_descriptor.contains("/*"),
        "Internal descriptor should contain wildcard derivation path"
    );
}

// --- 24-word mnemonic tests ---

#[rstest]
#[case(AddressType::Taproot)]
#[case(AddressType::Segwit)]
fn derive_descriptors_works_with_24_word_mnemonic(#[case] address_type: AddressType) {
    let pair = descriptors::derive_descriptors(
        TEST_MNEMONIC_24,
        BitcoinNetwork::Signet,
        address_type,
        DEFAULT_ACCOUNT_ID,
    )
    .unwrap();
    assert!(!pair.external_descriptor.is_empty());
    assert!(!pair.internal_descriptor.is_empty());
}

// --- Error case tests ---

#[test]
fn derive_descriptors_rejects_invalid_mnemonic() {
    let result = descriptors::derive_descriptors(
        "invalid mnemonic words here that are definitely not valid bip39",
        BitcoinNetwork::Signet,
        AddressType::Taproot,
        DEFAULT_ACCOUNT_ID,
    );
    assert!(result.is_err());
}

#[test]
fn derive_descriptors_rejects_empty_mnemonic() {
    let result = descriptors::derive_descriptors(
        "",
        BitcoinNetwork::Signet,
        AddressType::Taproot,
        DEFAULT_ACCOUNT_ID,
    );
    assert!(result.is_err());
}

// --- Account ID tests ---

#[test]
fn different_account_ids_produce_different_descriptors() {
    let account_0 = descriptors::derive_descriptors(
        TEST_MNEMONIC_12,
        BitcoinNetwork::Signet,
        AddressType::Taproot,
        DEFAULT_ACCOUNT_ID,
    )
    .unwrap();
    let account_1 = descriptors::derive_descriptors(
        TEST_MNEMONIC_12,
        BitcoinNetwork::Signet,
        AddressType::Taproot,
        1,
    )
    .unwrap();
    assert_ne!(account_0, account_1);
}

#[test]
fn account_id_appears_in_derivation_path() {
    let pair = descriptors::derive_descriptors(
        TEST_MNEMONIC_12,
        BitcoinNetwork::Signet,
        AddressType::Taproot,
        5,
    )
    .unwrap();
    assert!(
        pair.external_descriptor.contains("/86'/1'/5'/0/*"),
        "External descriptor should contain account 5 in path, got: {}",
        pair.external_descriptor,
    );
    assert!(
        pair.internal_descriptor.contains("/86'/1'/5'/1/*"),
        "Internal descriptor should contain account 5 in path, got: {}",
        pair.internal_descriptor,
    );
}

#[test]
fn account_id_zero_matches_default_derivation_path() {
    let pair = descriptors::derive_descriptors(
        TEST_MNEMONIC_12,
        BitcoinNetwork::Signet,
        AddressType::Taproot,
        DEFAULT_ACCOUNT_ID,
    )
    .unwrap();
    assert!(
        pair.external_descriptor.contains("/86'/1'/0'/0/*"),
        "Account 0 should produce standard BIP86 path, got: {}",
        pair.external_descriptor,
    );
}

#[rstest]
#[case(AddressType::Taproot, 3, "/86'/1'/3'/0/*")]
#[case(AddressType::Segwit, 3, "/84'/1'/3'/0/*")]
fn account_id_works_for_all_address_types(
    #[case] address_type: AddressType,
    #[case] account_id: u32,
    #[case] expected_path_fragment: &str,
) {
    let pair = descriptors::derive_descriptors(
        TEST_MNEMONIC_12,
        BitcoinNetwork::Signet,
        address_type,
        account_id,
    )
    .unwrap();
    assert!(
        pair.external_descriptor.contains(expected_path_fragment),
        "Expected path fragment '{}' in descriptor, got: {}",
        expected_path_fragment,
        pair.external_descriptor,
    );
}

// --- Descriptor contains private key material (for signing) ---

#[test]
fn descriptors_contain_private_key_material() {
    let pair = descriptors::derive_descriptors(
        TEST_MNEMONIC_12,
        BitcoinNetwork::Signet,
        AddressType::Taproot,
        DEFAULT_ACCOUNT_ID,
    )
    .unwrap();
    // BDK descriptor templates with Xpriv include the private key
    // in the descriptor string (tprv... for testnet/signet, xprv... for mainnet)
    let has_private_key =
        pair.external_descriptor.contains("prv") || pair.external_descriptor.contains("tprv");
    assert!(
        has_private_key,
        "External descriptor should contain private key material for signing capability"
    );
}

// --- Public descriptor (safe to display and export) ---

const PUBLIC_DESCRIPTOR_ADDRESS_SAMPLE_COUNT: u32 = 5;

fn external_public_descriptor(network: BitcoinNetwork, address_type: AddressType) -> String {
    let pair = descriptors::derive_descriptors(
        TEST_MNEMONIC_12,
        network,
        address_type,
        DEFAULT_ACCOUNT_ID,
    )
    .unwrap();
    descriptors::public_descriptor_from_private(&pair.external_descriptor).unwrap()
}

#[rstest]
#[case(BitcoinNetwork::Signet, AddressType::Taproot)]
#[case(BitcoinNetwork::Bitcoin, AddressType::Segwit)]
fn public_descriptor_contains_no_private_key_material(
    #[case] network: BitcoinNetwork,
    #[case] address_type: AddressType,
) {
    let public_descriptor = external_public_descriptor(network, address_type);
    assert!(
        !public_descriptor.contains("prv"),
        "Public descriptor must not contain an extended private key, got: {public_descriptor}"
    );
}

#[rstest]
#[case(
    BitcoinNetwork::Signet,
    AddressType::Taproot,
    "tr([",
    "/86'/1'/0']tpub"
)]
#[case(
    BitcoinNetwork::Bitcoin,
    AddressType::Segwit,
    "wpkh([",
    "/84'/0'/0']xpub"
)]
fn public_descriptor_records_key_origin_and_external_path(
    #[case] network: BitcoinNetwork,
    #[case] address_type: AddressType,
    #[case] expected_prefix: &str,
    #[case] expected_origin_suffix: &str,
) {
    let public_descriptor = external_public_descriptor(network, address_type);
    assert!(
        public_descriptor.starts_with(expected_prefix),
        "Expected prefix '{expected_prefix}', got: {public_descriptor}"
    );
    assert!(
        public_descriptor.contains(expected_origin_suffix),
        "Expected key origin ending in '{expected_origin_suffix}', got: {public_descriptor}"
    );
    assert!(
        public_descriptor.contains("/0/*)#"),
        "Expected external path with checksum, got: {public_descriptor}"
    );
}

#[test]
fn public_descriptor_derives_same_addresses_as_private_wallet() {
    use bdk_wallet::KeychainKind;
    use bdk_wallet::bitcoin::Network;
    use bdk_wallet::miniscript::{Descriptor, DescriptorPublicKey};
    use std::str::FromStr;

    let pair = descriptors::derive_descriptors(
        TEST_MNEMONIC_12,
        BitcoinNetwork::Signet,
        AddressType::Taproot,
        DEFAULT_ACCOUNT_ID,
    )
    .unwrap();
    let private_wallet = bitcoin_codex_crypto::wallet::create_wallet(
        &pair.external_descriptor,
        &pair.internal_descriptor,
        BitcoinNetwork::Signet,
    )
    .unwrap();
    let public_descriptor = Descriptor::<DescriptorPublicKey>::from_str(
        &descriptors::public_descriptor_from_private(&pair.external_descriptor).unwrap(),
    )
    .unwrap();

    for index in 0..PUBLIC_DESCRIPTOR_ADDRESS_SAMPLE_COUNT {
        let private_wallet_address = private_wallet
            .peek_address(KeychainKind::External, index)
            .address;
        let public_descriptor_address = public_descriptor
            .at_derivation_index(index)
            .unwrap()
            .address(Network::Signet)
            .unwrap();
        assert_eq!(
            public_descriptor_address, private_wallet_address,
            "Address mismatch at index {index}"
        );
    }
}

#[test]
fn public_descriptor_rejects_invalid_descriptor() {
    assert!(descriptors::public_descriptor_from_private("not a descriptor").is_err());
}

#[rstest]
#[case(BitcoinNetwork::Signet, AddressType::Taproot)]
#[case(BitcoinNetwork::Bitcoin, AddressType::Segwit)]
fn public_descriptor_from_private_is_stable_on_a_public_input(
    #[case] network: BitcoinNetwork,
    #[case] address_type: AddressType,
) {
    let public_descriptor = external_public_descriptor(network, address_type);
    let converted_again = descriptors::public_descriptor_from_private(&public_descriptor).unwrap();
    assert_eq!(converted_again, public_descriptor);
}
