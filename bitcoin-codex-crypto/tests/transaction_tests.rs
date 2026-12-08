#![cfg(not(target_arch = "wasm32"))]

mod common;

use bitcoin::{Network, OutPoint, Txid};
use bitcoin_codex_crypto::transaction::{self, UX_DUST_FLOOR_SATS};
use bitcoin_codex_crypto::types::AddressType;
use common::wallet_fixtures::{
    DEFAULT_ADDRESS_TYPE, DEFAULT_NETWORK, create_test_wallet, fund_test_wallet,
};
use rstest::rstest;
use std::str::FromStr;

const VALID_SIGNET_ADDRESS: &str = "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx";
const FUNDING_AMOUNT: u64 = 100_000;
const SEND_AMOUNT: u64 = 10_000;
const FEE_RATE: f64 = 2.0;

fn funded_wallet() -> bdk_wallet::Wallet {
    let mut wallet = create_test_wallet(DEFAULT_NETWORK, DEFAULT_ADDRESS_TYPE);
    fund_test_wallet(&mut wallet, FUNDING_AMOUNT);
    wallet
}

// --- Error case tests ---

#[test]
fn prepare_onchain_send_accepts_address_with_pasted_invisible_characters() {
    let mut wallet = funded_wallet();
    let mut polluted = String::from("\n`");
    for (index, character) in VALID_SIGNET_ADDRESS.chars().enumerate() {
        if index == 8 {
            polluted.push('\u{200B}');
        }
        polluted.push(character);
    }
    polluted.push('`');
    polluted.push('\u{FEFF}');

    let outcome = transaction::prepare_onchain_send(
        &mut wallet,
        &polluted,
        SEND_AMOUNT,
        FEE_RATE,
        Network::Testnet,
        false,
        None,
    );
    assert!(
        outcome.is_ok(),
        "pasted invisible characters must not block a valid address: {outcome:?}"
    );
}

#[test]
fn prepare_onchain_send_rejects_undecodable_bech32_without_legacy_wording() {
    let mut wallet = funded_wallet();
    let undecodable = format!("tb1q{}", "q".repeat(60));
    let error = transaction::prepare_onchain_send(
        &mut wallet,
        &undecodable,
        SEND_AMOUNT,
        FEE_RATE,
        Network::Testnet,
        false,
        None,
    )
    .expect_err("undecodable address must be rejected");

    let message = error.to_string();
    assert!(
        message.contains("Invalid Bitcoin address (could not decode)"),
        "unexpected message: {message}"
    );
    assert!(
        !message.to_lowercase().contains("legacy address"),
        "misleading legacy wording: {message}"
    );
}

#[test]
fn build_transaction_rejects_invalid_address() {
    let mut wallet = funded_wallet();
    let result = transaction::build_transaction(
        &mut wallet,
        "not-a-bitcoin-address",
        SEND_AMOUNT,
        FEE_RATE,
        Network::Testnet,
    );
    assert!(result.is_err(), "Invalid address must be rejected");
}

#[test]
fn build_transaction_rejects_insufficient_funds() {
    let mut wallet = create_test_wallet(DEFAULT_NETWORK, DEFAULT_ADDRESS_TYPE);
    let result = transaction::build_transaction(
        &mut wallet,
        VALID_SIGNET_ADDRESS,
        SEND_AMOUNT,
        FEE_RATE,
        Network::Testnet,
    );
    assert!(result.is_err(), "Wallet with no UTXOs must reject tx build");
}

#[test]
fn build_transaction_rejects_zero_amount() {
    let mut wallet = funded_wallet();
    let result = transaction::build_transaction(
        &mut wallet,
        VALID_SIGNET_ADDRESS,
        0,
        FEE_RATE,
        Network::Testnet,
    );
    assert!(result.is_err(), "Zero-amount transaction must be rejected");
}

#[test]
fn build_transaction_rejects_invalid_fee_rate() {
    let mut wallet = funded_wallet();
    for bad_rate in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY, -1.0, 0.0] {
        let result = transaction::build_transaction(
            &mut wallet,
            VALID_SIGNET_ADDRESS,
            SEND_AMOUNT,
            bad_rate,
            Network::Testnet,
        );
        assert!(result.is_err(), "Fee rate {:?} must be rejected", bad_rate);
    }
}

#[test]
fn build_transaction_rejects_address_wrong_network() {
    let mut wallet = funded_wallet();
    // Mainnet address used with Testnet: require_network fails.
    let mainnet_addr = "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx";
    let result = transaction::build_transaction(
        &mut wallet,
        mainnet_addr,
        SEND_AMOUNT,
        FEE_RATE,
        Network::Testnet,
    );
    assert!(
        result.is_err(),
        "Address for a different network must be rejected"
    );
}

#[test]
fn prepare_onchain_send_raises_below_dust_floor() {
    let mut wallet = funded_wallet();
    let outcome = transaction::prepare_onchain_send(
        &mut wallet,
        VALID_SIGNET_ADDRESS,
        100,
        FEE_RATE,
        Network::Testnet,
        false,
        None,
    )
    .expect("Prepare below dust should clamp and succeed");

    assert_eq!(outcome.final_amount_sats, UX_DUST_FLOOR_SATS);
    assert!(outcome.raised_to_min_dust);
    assert_eq!(outcome.original_amount_sats, 100);
    assert!(
        !outcome.psbt_base64.is_empty(),
        "PSBT base64 must be returned"
    );
    assert!(!outcome.change_free_bump_available);
    assert!(outcome.fee_sats > 0, "Prepare must return a positive fee");
}

#[test]
fn prepare_onchain_send_returns_positive_fee_sats() {
    let mut wallet = funded_wallet();
    let outcome = transaction::prepare_onchain_send(
        &mut wallet,
        VALID_SIGNET_ADDRESS,
        SEND_AMOUNT,
        FEE_RATE,
        Network::Testnet,
        false,
        None,
    )
    .expect("Prepare should succeed");

    assert!(outcome.fee_sats > 0, "fee_sats must be positive");
    assert!(
        outcome.total_input_sats > 0,
        "total_input_sats must be positive"
    );
    assert!(
        !outcome.input_utxos.is_empty(),
        "input_utxos must list selected coins"
    );
    assert!(
        outcome
            .input_utxos
            .iter()
            .all(|input| input.amount_sats > 0),
        "each input_utxo must have positive amount"
    );
    assert_eq!(
        outcome.change_sats + outcome.fee_sats + outcome.final_amount_sats,
        outcome.total_input_sats,
        "change + fee + payment must equal input sum"
    );
}

#[test]
fn prepare_onchain_send_apply_change_free_bump_matches_first_pass_when_no_bump_path() {
    let mut wallet = funded_wallet();
    let first = transaction::prepare_onchain_send(
        &mut wallet,
        VALID_SIGNET_ADDRESS,
        SEND_AMOUNT,
        FEE_RATE,
        Network::Testnet,
        false,
        None,
    )
    .expect("first prepare");

    let second = transaction::prepare_onchain_send(
        &mut wallet,
        VALID_SIGNET_ADDRESS,
        SEND_AMOUNT,
        FEE_RATE,
        Network::Testnet,
        true,
        None,
    )
    .expect("second prepare");

    if first.change_free_bump_available {
        assert!(
            second.bumped_change_free,
            "second pass with bump must apply when bump path exists"
        );
        assert_eq!(second.final_amount_sats, first.change_free_max_sats);
    } else {
        assert_eq!(
            second.final_amount_sats, first.final_amount_sats,
            "without a bump path, amount must match exact prepare"
        );
        assert!(!second.bumped_change_free);
    }
}

// --- Happy-path tests ---

#[test]
fn build_transaction_creates_valid_psbt() {
    let mut wallet = funded_wallet();
    let psbt = transaction::build_transaction(
        &mut wallet,
        VALID_SIGNET_ADDRESS,
        SEND_AMOUNT,
        FEE_RATE,
        Network::Testnet,
    )
    .expect("Building a transaction with sufficient funds should succeed");

    assert!(
        !psbt.unsigned_tx.output.is_empty(),
        "PSBT must contain at least one output"
    );

    let has_recipient_output = psbt
        .unsigned_tx
        .output
        .iter()
        .any(|output| output.value.to_sat() == SEND_AMOUNT);
    assert!(
        has_recipient_output,
        "PSBT must contain the recipient output"
    );
}

#[test]
fn build_transaction_respects_fee_rate() {
    let mut wallet = funded_wallet();
    let psbt = transaction::build_transaction(
        &mut wallet,
        VALID_SIGNET_ADDRESS,
        SEND_AMOUNT,
        FEE_RATE,
        Network::Testnet,
    )
    .expect("Building a transaction should succeed");

    let total_input: u64 = psbt
        .unsigned_tx
        .input
        .iter()
        .zip(psbt.inputs.iter())
        .map(|(_txin, psbt_input)| {
            psbt_input
                .witness_utxo
                .as_ref()
                .map(|utxo| utxo.value.to_sat())
                .unwrap_or(0)
        })
        .sum();
    let total_output: u64 = psbt
        .unsigned_tx
        .output
        .iter()
        .map(|output| output.value.to_sat())
        .sum();
    let fee = total_input.saturating_sub(total_output);

    assert!(fee > 0, "Transaction must have a non-zero fee");
}

// --- Signing and extraction tests ---

#[test]
fn sign_transaction_produces_finalized_psbt() {
    let mut wallet = funded_wallet();
    let mut psbt = transaction::build_transaction(
        &mut wallet,
        VALID_SIGNET_ADDRESS,
        SEND_AMOUNT,
        FEE_RATE,
        Network::Testnet,
    )
    .expect("Build should succeed");

    let finalized =
        transaction::sign_transaction(&wallet, &mut psbt).expect("Signing should succeed");
    assert!(finalized, "PSBT must be finalized after signing");
}

#[test]
fn sign_funding_psbt_does_not_insert_the_transaction_until_apply() {
    let mut wallet = funded_wallet();
    let psbt = transaction::build_transaction(
        &mut wallet,
        VALID_SIGNET_ADDRESS,
        SEND_AMOUNT,
        FEE_RATE,
        Network::Testnet,
    )
    .expect("Build should succeed");

    let signed =
        transaction::sign_funding_psbt(&wallet, &psbt.to_string()).expect("Signing should succeed");
    assert!(
        signed.psbt_base64.parse::<bitcoin::Psbt>().is_ok(),
        "Signed PSBT must stay parseable"
    );
    assert!(
        !wallet_lists_txid(&wallet, &signed.txid),
        "Signing must not insert the funding transaction"
    );

    transaction::apply_unconfirmed_funding_transaction(
        &mut wallet,
        &signed.raw_tx_hex,
        1_700_000_000,
    )
    .expect("Apply should succeed");
    assert!(
        wallet_lists_txid(&wallet, &signed.txid),
        "Applied funding transaction must be visible to the wallet"
    );
}

fn wallet_lists_txid(wallet: &bdk_wallet::Wallet, txid: &str) -> bool {
    wallet
        .transactions()
        .any(|canonical_tx| canonical_tx.tx_node.txid.to_string() == txid)
}

fn wallet_has_no_signers(wallet: &bdk_wallet::Wallet) -> bool {
    use bdk_wallet::KeychainKind;
    wallet
        .get_signers(KeychainKind::External)
        .signers()
        .is_empty()
        && wallet
            .get_signers(KeychainKind::Internal)
            .signers()
            .is_empty()
}

fn funded_watch_only_wallet() -> bdk_wallet::Wallet {
    funded_watch_only_wallet_of_type(DEFAULT_ADDRESS_TYPE)
}

fn funded_watch_only_wallet_of_type(address_type: AddressType) -> bdk_wallet::Wallet {
    use bitcoin_codex_crypto::descriptors;
    use bitcoin_codex_crypto::wallet;
    use common::wallet_fixtures::descriptors_for_test;

    let pair = descriptors_for_test(DEFAULT_NETWORK, address_type);
    let mut private_wallet = wallet::create_wallet(
        &pair.external_descriptor,
        &pair.internal_descriptor,
        DEFAULT_NETWORK,
    )
    .expect("private wallet");
    fund_test_wallet(&mut private_wallet, FUNDING_AMOUNT);
    let changeset = private_wallet
        .take_staged()
        .expect("funded wallet stages a changeset");
    let public_external =
        descriptors::public_descriptor_from_private(&pair.external_descriptor).unwrap();
    let public_internal =
        descriptors::public_descriptor_from_private(&pair.internal_descriptor).unwrap();
    wallet::load_wallet(
        &public_external,
        &public_internal,
        DEFAULT_NETWORK,
        changeset,
    )
    .expect("public descriptors load the private-descriptor changeset")
}

fn spendable_psbt(wallet: &mut bdk_wallet::Wallet) -> bitcoin::Psbt {
    transaction::build_transaction(
        wallet,
        VALID_SIGNET_ADDRESS,
        SEND_AMOUNT,
        FEE_RATE,
        Network::Testnet,
    )
    .expect("watch-only wallet can still build a PSBT")
}

#[test]
fn public_descriptor_wallet_does_not_finalize_a_psbt() {
    let mut wallet = funded_watch_only_wallet();
    let mut psbt = spendable_psbt(&mut wallet);
    let finalized =
        transaction::sign_transaction(&wallet, &mut psbt).expect("sign returns a boolean");
    assert!(
        !finalized,
        "a watch-only wallet must not finalize a PSBT on its own"
    );
    assert!(wallet_has_no_signers(&wallet));
}

#[rstest]
#[case::taproot(AddressType::Taproot)]
#[case::segwit(AddressType::Segwit)]
fn signing_scope_finalizes_psbt_and_clears_signers(#[case] address_type: AddressType) {
    use bitcoin_codex_crypto::signing_keys;
    use common::wallet_fixtures::{DEFAULT_ACCOUNT_ID, TEST_MNEMONIC_12};

    let mut wallet = funded_watch_only_wallet_of_type(address_type);
    let mut psbt = spendable_psbt(&mut wallet);
    let finalized = signing_keys::with_signing_keys(
        &mut wallet,
        TEST_MNEMONIC_12,
        DEFAULT_NETWORK,
        address_type,
        DEFAULT_ACCOUNT_ID,
        |signing_wallet| transaction::sign_transaction(signing_wallet, &mut psbt),
    )
    .expect("matching mnemonic installs keys");
    assert!(finalized, "PSBT must be finalized inside the signing scope");
    assert!(
        wallet_has_no_signers(&wallet),
        "signing keys must be gone after the scope returns"
    );
}

#[test]
fn signing_scope_clears_signers_when_the_operation_fails() {
    use bitcoin_codex_crypto::error::CryptoError;
    use bitcoin_codex_crypto::signing_keys;
    use common::wallet_fixtures::DEFAULT_ACCOUNT_ID;
    use common::wallet_fixtures::TEST_MNEMONIC_12;

    let mut wallet = funded_watch_only_wallet();
    let error = signing_keys::with_signing_keys(
        &mut wallet,
        TEST_MNEMONIC_12,
        DEFAULT_NETWORK,
        DEFAULT_ADDRESS_TYPE,
        DEFAULT_ACCOUNT_ID,
        |_signing_wallet| -> Result<(), CryptoError> {
            Err(CryptoError::Transaction("sign failed".to_string()))
        },
    )
    .expect_err("the operation error must surface");
    assert_eq!(error.to_string(), "Transaction error: sign failed");
    assert!(
        wallet_has_no_signers(&wallet),
        "signing keys must be cleared when the operation returns an error"
    );
}

#[test]
fn wrong_mnemonic_returns_signing_key_mismatch_and_installs_nothing() {
    use bitcoin_codex_crypto::error::{CODE_SIGNING_KEY_MISMATCH, CryptoError};
    use bitcoin_codex_crypto::signing_keys;
    use common::wallet_fixtures::{DEFAULT_ACCOUNT_ID, TEST_MNEMONIC_24};

    let mut wallet = funded_watch_only_wallet();
    let error = signing_keys::with_signing_keys(
        &mut wallet,
        TEST_MNEMONIC_24,
        DEFAULT_NETWORK,
        DEFAULT_ADDRESS_TYPE,
        DEFAULT_ACCOUNT_ID,
        |_signing_wallet| -> Result<(), CryptoError> {
            panic!("a mismatched mnemonic must not run the signing operation")
        },
    )
    .expect_err("mismatched mnemonic");
    assert_eq!(error.code(), CODE_SIGNING_KEY_MISMATCH);
    assert!(wallet_has_no_signers(&wallet));
}

#[test]
fn extract_transaction_returns_valid_tx() {
    let mut wallet = funded_wallet();
    let mut psbt = transaction::build_transaction(
        &mut wallet,
        VALID_SIGNET_ADDRESS,
        SEND_AMOUNT,
        FEE_RATE,
        Network::Testnet,
    )
    .expect("Build should succeed");

    transaction::sign_transaction(&wallet, &mut psbt).expect("Signing should succeed");

    let tx = transaction::extract_transaction(psbt).expect("Extraction should succeed");
    assert!(
        !tx.input.is_empty(),
        "Extracted transaction must have inputs"
    );
    assert!(
        !tx.output.is_empty(),
        "Extracted transaction must have outputs"
    );
}

// --- Manual UTXO selection ---

const PARSE_TEST_TXID: &str = "0000000000000000000000000000000000000000000000000000000000000001";

#[test]
fn parse_selected_outpoints_json_none_and_whitespace_returns_none() {
    assert_eq!(
        transaction::parse_selected_outpoints_json(None).unwrap(),
        None
    );
    assert_eq!(
        transaction::parse_selected_outpoints_json(Some("")).unwrap(),
        None
    );
    assert_eq!(
        transaction::parse_selected_outpoints_json(Some("   ")).unwrap(),
        None
    );
}

#[test]
fn parse_selected_outpoints_json_empty_array_returns_some_empty() {
    let parsed = transaction::parse_selected_outpoints_json(Some("[]")).unwrap();
    assert_eq!(parsed, Some(vec![]));
}

#[test]
fn parse_selected_outpoints_json_invalid_json_errors() {
    let result = transaction::parse_selected_outpoints_json(Some("not-json"));
    assert!(result.is_err(), "invalid JSON must error");
}

#[test]
fn parse_selected_outpoints_json_invalid_txid_errors() {
    let json = r#"[{"txid":"not-a-valid-txid","vout":0}]"#;
    let result = transaction::parse_selected_outpoints_json(Some(json));
    assert!(result.is_err(), "invalid txid must error");
}

#[test]
fn parse_selected_outpoints_json_valid_outpoint() {
    let json = format!(r#"[{{"txid":"{PARSE_TEST_TXID}","vout":1}}]"#);
    let parsed = transaction::parse_selected_outpoints_json(Some(&json)).unwrap();
    let outpoints = parsed.expect("expected Some");
    assert_eq!(outpoints.len(), 1);
    assert_eq!(outpoints[0].txid.to_string(), PARSE_TEST_TXID);
    assert_eq!(outpoints[0].vout, 1);
}

#[test]
fn prepare_onchain_send_manual_subset_uses_only_selected() {
    let mut wallet = funded_wallet();
    let listed = bitcoin_codex_crypto::wallet::list_wallet_utxos(&wallet);
    assert_eq!(listed.len(), 1);
    let outpoint = OutPoint {
        txid: Txid::from_str(&listed[0].txid).expect("valid txid"),
        vout: listed[0].vout,
    };

    let outcome = transaction::prepare_onchain_send(
        &mut wallet,
        VALID_SIGNET_ADDRESS,
        SEND_AMOUNT,
        FEE_RATE,
        Network::Testnet,
        false,
        Some(&[outpoint]),
    )
    .expect("manual selection with sufficient funds should succeed");

    assert_eq!(outcome.input_utxos.len(), 1);
    assert_eq!(outcome.input_utxos[0].txid, listed[0].txid);
    assert_eq!(outcome.input_utxos[0].vout, listed[0].vout);
}

#[test]
fn prepare_onchain_send_manual_subset_insufficient_fails() {
    let mut wallet = create_test_wallet(DEFAULT_NETWORK, DEFAULT_ADDRESS_TYPE);
    fund_test_wallet(&mut wallet, 10_000);
    let listed = bitcoin_codex_crypto::wallet::list_wallet_utxos(&wallet);
    let outpoint = OutPoint {
        txid: Txid::from_str(&listed[0].txid).expect("valid txid"),
        vout: listed[0].vout,
    };

    let result = transaction::prepare_onchain_send(
        &mut wallet,
        VALID_SIGNET_ADDRESS,
        SEND_AMOUNT,
        FEE_RATE,
        Network::Testnet,
        false,
        Some(&[outpoint]),
    );

    assert!(
        result.is_err(),
        "manual selection with insufficient funds must fail"
    );
}

#[test]
fn prepare_onchain_send_auto_selection_unchanged() {
    let mut wallet = funded_wallet();
    let outcome = transaction::prepare_onchain_send(
        &mut wallet,
        VALID_SIGNET_ADDRESS,
        SEND_AMOUNT,
        FEE_RATE,
        Network::Testnet,
        false,
        None,
    )
    .expect("auto prepare should succeed");

    assert!(!outcome.input_utxos.is_empty());
    assert!(outcome.fee_sats > 0);
}

#[test]
fn prepare_onchain_send_empty_manual_selection_fails() {
    let mut wallet = funded_wallet();
    let result = transaction::prepare_onchain_send(
        &mut wallet,
        VALID_SIGNET_ADDRESS,
        SEND_AMOUNT,
        FEE_RATE,
        Network::Testnet,
        false,
        Some(&[]),
    );

    assert!(result.is_err(), "empty manual selection must fail");
}
