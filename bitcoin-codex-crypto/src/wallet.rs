use std::collections::HashSet;

use bdk_wallet::chain::ChainPosition;
use bdk_wallet::chain::spk_client::SyncRequest;
use bdk_wallet::{ChangeSet, KeychainKind, Wallet};
use bitcoin::Network as BdkNetwork;
use bitcoin::Txid;

use crate::descriptors;
use crate::error::CryptoError;
use crate::p2a_cpfp::is_pay_to_anchor_cpfp_child;
use crate::transaction::WalletUtxoRow;
use crate::types::{
    AddressType, BalanceInfo, BitcoinNetwork, CreateWalletResult, ExternalReceiveGap,
    TransactionDetails,
};

/// BDK network for our [`BitcoinNetwork::Testnet`] mode. Public Esplora defaults use
/// Testnet4 (e.g. mempool.space/testnet4); BDK's `Network::Testnet` is Testnet3, which
/// mismatches that backend and surfaces as `HeaderHashNotFound` during sync.
pub(crate) fn bdk_network_for_app(network: BitcoinNetwork) -> BdkNetwork {
    match network {
        BitcoinNetwork::Testnet => BdkNetwork::Testnet4,
        // Mutinynet shares Signet address encoding; BDK has no Mutinynet variant.
        BitcoinNetwork::Mutinynet => BdkNetwork::Signet,
        _ => network.into(),
    }
}

/// Derive a watch-only wallet from a mnemonic.
///
/// The returned descriptors are public (xpub, key origin, checksum). Signing keys are not
/// stored on the wallet; a later sign call installs them from the mnemonic for that call only.
pub fn create_wallet_from_mnemonic(
    mnemonic: &str,
    network: BitcoinNetwork,
    address_type: AddressType,
    account_id: u32,
) -> Result<(CreateWalletResult, Wallet, ChangeSet), CryptoError> {
    let private_descriptors =
        descriptors::derive_descriptors(mnemonic, network, address_type, account_id)?;
    let external_descriptor =
        descriptors::public_descriptor_from_private(&private_descriptors.external_descriptor)?;
    let internal_descriptor =
        descriptors::public_descriptor_from_private(&private_descriptors.internal_descriptor)?;
    let mut bdk_wallet = create_wallet(&external_descriptor, &internal_descriptor, network)?;
    let first_address = get_new_address(&mut bdk_wallet);
    let initial_changeset = bdk_wallet.take_staged().unwrap_or_default();
    let changeset_json = serialize_changeset(&initial_changeset)?;
    let create_wallet_result = CreateWalletResult {
        external_descriptor,
        internal_descriptor,
        first_address,
        changeset_json,
    };
    Ok((create_wallet_result, bdk_wallet, initial_changeset))
}

/// Create a new BDK wallet from external and internal descriptor strings.
///
/// Returns the `Wallet` instance. Callers should immediately call
/// `wallet.take_staged()` to obtain the initial `ChangeSet` for persistence.
pub fn create_wallet(
    external_descriptor: &str,
    internal_descriptor: &str,
    network: BitcoinNetwork,
) -> Result<Wallet, CryptoError> {
    create_wallet_with_bdk_network(
        external_descriptor,
        internal_descriptor,
        bdk_network_for_app(network),
    )
}

/// Create a wallet using an explicit BDK network (e.g. tests or special cases).
pub fn create_wallet_with_bdk_network(
    external_descriptor: &str,
    internal_descriptor: &str,
    bdk_network: BdkNetwork,
) -> Result<Wallet, CryptoError> {
    let external_descriptor_string = external_descriptor.to_string();
    let internal_descriptor_string = internal_descriptor.to_string();
    Wallet::create(external_descriptor_string, internal_descriptor_string)
        .network(bdk_network)
        .create_wallet_no_persist()
        .map_err(|e| CryptoError::Wallet(e.to_string()))
}

/// Reload a previously persisted wallet from its descriptors and a `ChangeSet`.
///
/// Descriptors are public. The loaded wallet is watch-only; signing installs keys from the
/// mnemonic for the duration of that call. The `ChangeSet` must be non-empty (BDK returns
/// `None` for an empty changeset). A changeset written from the private form of the same
/// descriptors still loads, because both forms share a descriptor id.
///
/// Loads the changeset on the BDK network this app uses for `network`.
///
/// A testnet changeset that loads only as BDK `Network::Testnet` (testnet3) is not returned.
/// The error text includes `Network mismatch` so the app replaces that chain with an empty
/// testnet4 wallet. Testnet3 history is not kept and is not moved to another network.
pub fn load_wallet(
    external_descriptor: &str,
    internal_descriptor: &str,
    network: BitcoinNetwork,
    changeset: ChangeSet,
) -> Result<Wallet, CryptoError> {
    let app_bdk_network = bdk_network_for_app(network);
    match load_wallet_on_bdk_network(
        external_descriptor,
        internal_descriptor,
        app_bdk_network,
        changeset.clone(),
    ) {
        Ok(Some(loaded_wallet)) => Ok(loaded_wallet),
        Ok(None) => Err(CryptoError::Wallet(
            "Wallet could not be loaded from changeset".to_string(),
        )),
        Err(app_network_error) => {
            if network == BitcoinNetwork::Testnet
                && changeset_loads_as_testnet3(external_descriptor, internal_descriptor, changeset)
            {
                return Err(CryptoError::Wallet(
                    "Network mismatch: persisted chain is testnet3, this network is testnet4"
                        .to_string(),
                ));
            }
            Err(CryptoError::Wallet(app_network_error))
        }
    }
}

fn load_wallet_on_bdk_network(
    external_descriptor: &str,
    internal_descriptor: &str,
    bdk_network: BdkNetwork,
    changeset: ChangeSet,
) -> Result<Option<Wallet>, String> {
    Wallet::load()
        .descriptor(
            KeychainKind::External,
            Some(external_descriptor.to_string()),
        )
        .descriptor(
            KeychainKind::Internal,
            Some(internal_descriptor.to_string()),
        )
        .extract_keys()
        .check_network(bdk_network)
        .load_wallet_no_persist(changeset)
        .map_err(|error| error.to_string())
}

fn changeset_loads_as_testnet3(
    external_descriptor: &str,
    internal_descriptor: &str,
    changeset: ChangeSet,
) -> bool {
    matches!(
        load_wallet_on_bdk_network(
            external_descriptor,
            internal_descriptor,
            BdkNetwork::Testnet,
            changeset,
        ),
        Ok(Some(_)),
    )
}

/// Reveal the next unused external address and return it as a string.
pub fn get_new_address(wallet: &mut Wallet) -> String {
    wallet
        .reveal_next_address(KeychainKind::External)
        .address
        .to_string()
}

/// Return the last revealed external address without incrementing the index.
/// Use this when switching descriptor wallets to avoid burning address indices.
///
/// When nothing has been revealed yet, this peeks index 0. That script is not
/// watched by incremental sync until [`ensure_current_external_address`].
pub fn get_current_address(wallet: &Wallet) -> String {
    let index = wallet.derivation_index(KeychainKind::External).unwrap_or(0);
    wallet
        .peek_address(KeychainKind::External, index)
        .address
        .to_string()
}

/// Reveal external index 0 when the UI would already show it via [`get_current_address`].
///
/// Later calls return the last revealed address and do not advance the index.
pub fn ensure_current_external_address(wallet: &mut Wallet) -> String {
    if wallet.derivation_index(KeychainKind::External).is_none() {
        return get_new_address(wallet);
    }
    get_current_address(wallet)
}

/// Incremental Esplora sync request that includes the address [`get_current_address`] shows.
pub fn start_incremental_sync_request(
    wallet: &mut Wallet,
    now: u64,
) -> SyncRequest<(KeychainKind, u32)> {
    ensure_current_external_address(wallet);
    wallet.start_sync_with_revealed_spks_at(now).build()
}

/// Height of the newest block the wallet has synced. Coins confirmed above it still look unconfirmed.
pub fn local_chain_tip_height(wallet: &Wallet) -> u32 {
    wallet.local_chain().tip().height()
}

/// Receive count of the last revealed external address, and the trailing unused gap.
///
/// The count is distinct canonical transaction ids from [`Wallet::list_output`] that pay
/// that index. Spent outputs still count. Change outputs are ignored. `revealed` is false
/// until the external chain has been revealed; a peeked index is not a gap.
pub fn external_receive_gap(wallet: &Wallet) -> ExternalReceiveGap {
    let Some(last_revealed) = wallet.derivation_index(KeychainKind::External) else {
        return ExternalReceiveGap {
            revealed: false,
            index: 0,
            receive_count: 0,
            gap: 0,
        };
    };

    let mut last_paid_index: Option<u32> = None;
    let mut receive_txids = HashSet::<Txid>::new();
    for output in wallet.list_output() {
        if output.keychain != KeychainKind::External {
            continue;
        }
        last_paid_index = Some(match last_paid_index {
            Some(current) => current.max(output.derivation_index),
            None => output.derivation_index,
        });
        if output.derivation_index == last_revealed {
            receive_txids.insert(output.outpoint.txid);
        }
    }

    let gap = match last_paid_index {
        Some(last_paid) => last_revealed.saturating_sub(last_paid),
        None => last_revealed.saturating_add(1),
    };

    ExternalReceiveGap {
        revealed: true,
        index: last_revealed,
        receive_count: u32::try_from(receive_txids.len()).unwrap_or(u32::MAX),
        gap,
    }
}

/// Return the current wallet balance broken down by confirmation status.
pub fn get_balance(wallet: &Wallet) -> BalanceInfo {
    let balance = wallet.balance();
    BalanceInfo {
        confirmed_sats: balance.confirmed.to_sat(),
        trusted_pending_sats: balance.trusted_pending.to_sat(),
        untrusted_pending_sats: balance.untrusted_pending.to_sat(),
        immature_sats: balance.immature.to_sat(),
        total_sats: balance.total().to_sat(),
    }
}

fn keychain_label(keychain: KeychainKind) -> &'static str {
    match keychain {
        KeychainKind::External => "external",
        KeychainKind::Internal => "internal",
    }
}

/// List all unspent outputs owned by the wallet (for coin control UI).
pub fn list_wallet_utxos(wallet: &Wallet) -> Vec<WalletUtxoRow> {
    wallet
        .list_unspent()
        .map(|local_output| {
            let is_confirmed =
                matches!(local_output.chain_position, ChainPosition::Confirmed { .. });
            let address = wallet
                .peek_address(local_output.keychain, local_output.derivation_index)
                .address
                .to_string();

            WalletUtxoRow {
                address,
                amount_sats: local_output.txout.value.to_sat(),
                txid: local_output.outpoint.txid.to_string(),
                vout: local_output.outpoint.vout,
                is_confirmed,
                keychain: keychain_label(local_output.keychain).to_string(),
            }
        })
        .collect()
}

/// Serialize a `ChangeSet` to a JSON string for persistence.
pub fn serialize_changeset(changeset: &ChangeSet) -> Result<String, CryptoError> {
    serde_json::to_string(changeset).map_err(Into::into)
}

/// Deserialize a `ChangeSet` from a JSON string.
pub fn deserialize_changeset(json: &str) -> Result<ChangeSet, CryptoError> {
    serde_json::from_str(json).map_err(Into::into)
}

/// Return a list of all relevant wallet transactions with summary details.
pub fn get_transaction_list(wallet: &Wallet) -> Vec<TransactionDetails> {
    wallet
        .transactions()
        .map(|wallet_tx| {
            let tx = &wallet_tx.tx_node.tx;
            let txid = tx.compute_txid();
            let (sent, received) = wallet.sent_and_received(tx);
            let fee = wallet.calculate_fee(tx).ok();

            let (is_confirmed, confirmation_block_height, confirmation_time) =
                match &wallet_tx.chain_position {
                    ChainPosition::Confirmed { anchor, .. } => (
                        true,
                        Some(anchor.block_id.height),
                        Some(anchor.confirmation_time),
                    ),
                    ChainPosition::Unconfirmed { .. } => (false, None, None),
                };

            TransactionDetails {
                txid: txid.to_string(),
                sent_sats: sent.to_sat(),
                received_sats: received.to_sat(),
                fee_sats: fee.map(|fee_amount| fee_amount.to_sat()),
                confirmation_block_height,
                confirmation_time,
                is_confirmed,
                is_lab_tx: false,
                is_cpfp_fee_bump: is_pay_to_anchor_cpfp_child(tx),
            }
        })
        .collect()
}
