use std::cell::{Cell, RefCell};

use bdk_wallet::chain::Merge;
use bdk_wallet::{ChangeSet, KeychainKind, Wallet as BdkWallet};
use bitcoin::Txid;
use wasm_bindgen::prelude::*;

/// Current Unix time in seconds. Used for sync/full_scan request building so production and tests use the same `_at(now)` API.
pub(crate) fn current_unix_time() -> u64 {
    #[cfg(target_arch = "wasm32")]
    {
        (js_sys::Date::now() / 1000.0) as u64
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("system time before UNIX_EPOCH")
            .as_secs()
    }
}

pub mod address_input;
pub mod blockchain;
pub mod descriptors;
pub mod error;
use crate::error::{
    CODE_NO_ACTIVE_WALLET, CODE_WALLET_ALREADY_BORROWED, CODE_WALLET_NOT_LOADED_FOR_LAB,
    CryptoError, MSG_NO_ACTIVE_WALLET, MSG_WALLET_ALREADY_BORROWED, MSG_WALLET_NOT_LOADED_FOR_LAB,
    MapDisplayErrToJs, MapErrToJs, wasm_crypto_error,
};
pub mod esplora;
pub mod esplora_network_identity;
pub mod esplora_tx_anchor_reconcile;
pub mod lab;
pub mod lab_entity_wallet;
pub mod lab_psbt;
pub mod mnemonic;
pub mod p2a_cpfp;
pub mod signing_keys;
pub mod sync;
pub mod synthetic_confirmed_receive;
#[cfg(test)]
mod tests;
pub mod transaction;
pub mod types;
pub mod validation;
pub mod wallet;
pub mod wallet_session;

#[wasm_bindgen(start)]
pub fn init() {
    console_error_panic_hook::set_once();
}

thread_local! {
    static ACTIVE_WALLET: RefCell<Option<BdkWallet>> = const { RefCell::new(None) };
    /// App network of `ACTIVE_WALLET`. BDK maps Signet and Mutinynet to the same network.
    static ACTIVE_WALLET_NETWORK: Cell<Option<types::BitcoinNetwork>> = const { Cell::new(None) };
    /// Bumps on every `create_wallet` / `load_wallet` so an in-flight scan cannot apply onto a replacement.
    static ACTIVE_WALLET_GENERATION: Cell<u64> = const { Cell::new(0) };
    static ACCUMULATED_CHANGESET: RefCell<ChangeSet> = RefCell::new(ChangeSet::default());
    static EXTERNAL_DESCRIPTOR_FOR_LAB: RefCell<String> = const { RefCell::new(String::new()) };
    static INTERNAL_DESCRIPTOR_FOR_LAB: RefCell<String> = const { RefCell::new(String::new()) };
}

fn with_wallet<F, R>(wallet_callback: F) -> Result<R, JsValue>
where
    F: FnOnce(&BdkWallet) -> R,
{
    ACTIVE_WALLET.with(|wallet_cell| {
        let wallet_borrow = wallet_cell.try_borrow().map_err(|_| {
            wasm_crypto_error(CODE_WALLET_ALREADY_BORROWED, MSG_WALLET_ALREADY_BORROWED)
        })?;
        let wallet_ref = wallet_borrow
            .as_ref()
            .ok_or_else(|| wasm_crypto_error(CODE_NO_ACTIVE_WALLET, MSG_NO_ACTIVE_WALLET))?;
        Ok(wallet_callback(wallet_ref))
    })
}

fn with_wallet_mut<F, R>(wallet_callback: F) -> Result<R, JsValue>
where
    F: FnOnce(&mut BdkWallet) -> R,
{
    ACTIVE_WALLET.with(|wallet_cell| {
        let mut wallet_borrow_mut = wallet_cell.try_borrow_mut().map_err(|_| {
            wasm_crypto_error(CODE_WALLET_ALREADY_BORROWED, MSG_WALLET_ALREADY_BORROWED)
        })?;
        let wallet_ref = wallet_borrow_mut
            .as_mut()
            .ok_or_else(|| wasm_crypto_error(CODE_NO_ACTIVE_WALLET, MSG_NO_ACTIVE_WALLET))?;
        Ok(wallet_callback(wallet_ref))
    })
}

/// Decrypt-time signing keys for one operation. The active wallet is watch-only outside it.
fn with_active_wallet_signing_keys<F, R>(
    mnemonic: &str,
    address_type: &str,
    account_id: u32,
    operation: F,
) -> Result<R, JsValue>
where
    F: FnOnce(&mut BdkWallet) -> Result<R, CryptoError>,
{
    let bitcoin_network = ACTIVE_WALLET_NETWORK
        .with(Cell::get)
        .ok_or_else(|| wasm_crypto_error(CODE_NO_ACTIVE_WALLET, MSG_NO_ACTIVE_WALLET))?;
    let address_type_enum = types::AddressType::try_from(address_type).map_err(JsValue::from)?;
    with_wallet_mut(|wallet| {
        signing_keys::with_signing_keys(
            wallet,
            mnemonic,
            bitcoin_network,
            address_type_enum,
            account_id,
            operation,
        )
    })?
    .map_err(JsValue::from)
}

/// Collect any staged changes from the wallet and merge them into the accumulator.
fn accumulate_staged_changes() {
    ACTIVE_WALLET.with(|wallet_cell| {
        let mut wallet_borrow_mut = wallet_cell.borrow_mut();
        if let Some(wallet_ref) = wallet_borrow_mut.as_mut()
            && let Some(staged) = wallet_ref.take_staged()
        {
            ACCUMULATED_CHANGESET.with(|changeset_cell| {
                changeset_cell.borrow_mut().merge(staged);
            });
        }
    });
}

// ---------------------------------------------------------------------------
// Mnemonic / descriptor wrappers (Phase 3)
// ---------------------------------------------------------------------------

#[wasm_bindgen]
pub fn generate_mnemonic(word_count: u32) -> Result<String, JsValue> {
    mnemonic::generate_mnemonic(word_count).map_err(Into::into)
}

#[wasm_bindgen]
pub fn validate_mnemonic(mnemonic_str: &str) -> Result<bool, JsValue> {
    match mnemonic::validate_mnemonic(mnemonic_str) {
        Ok(()) => Ok(true),
        Err(_) => Ok(false),
    }
}

/// Same parser the signer uses for a send destination. Returns false for an unknown network.
#[wasm_bindgen]
pub fn bitcoin_address_is_valid(raw: &str, network: &str) -> bool {
    let Ok(bitcoin_network) = types::BitcoinNetwork::try_from(network) else {
        return false;
    };
    address_input::parse_bitcoin_address(raw, bitcoin::Network::from(bitcoin_network)).is_ok()
}

#[wasm_bindgen]
pub fn derive_descriptors(
    mnemonic_str: &str,
    network: &str,
    address_type: &str,
    account_id: u32,
) -> Result<JsValue, JsValue> {
    let bitcoin_network = types::BitcoinNetwork::try_from(network).map_err(JsValue::from)?;
    let address_type_enum = types::AddressType::try_from(address_type).map_err(JsValue::from)?;

    let descriptor_pair = descriptors::derive_descriptors(
        mnemonic_str,
        bitcoin_network,
        address_type_enum,
        account_id,
    )
    .map_err(JsValue::from)?;

    serde_wasm_bindgen::to_value(&descriptor_pair).map_display_err_to_js()
}

/// Public form of a descriptor (no private keys, with key origin and checksum).
#[wasm_bindgen]
pub fn public_descriptor_from_private(descriptor: &str) -> Result<String, JsValue> {
    descriptors::public_descriptor_from_private(descriptor).map_err(Into::into)
}

// ---------------------------------------------------------------------------
// Wallet wrappers
// ---------------------------------------------------------------------------

fn build_create_wallet_result(
    mnemonic_str: &str,
    network: &str,
    address_type: &str,
    account_id: u32,
) -> Result<(types::CreateWalletResult, BdkWallet, ChangeSet), JsValue> {
    let bitcoin_network = types::BitcoinNetwork::try_from(network).map_err(JsValue::from)?;
    let address_type_enum = types::AddressType::try_from(address_type).map_err(JsValue::from)?;
    wallet::create_wallet_from_mnemonic(
        mnemonic_str,
        bitcoin_network,
        address_type_enum,
        account_id,
    )
    .map_err(JsValue::from)
}

/// Create a new wallet from a mnemonic, network, address type, and account index.
///
/// Derives descriptors internally, creates the BDK wallet, stores it in
/// thread-local state, and returns a `CreateWalletResult` as JsValue.
#[wasm_bindgen]
pub fn create_wallet(
    mnemonic_str: &str,
    network: &str,
    address_type: &str,
    account_id: u32,
) -> Result<JsValue, JsValue> {
    let bitcoin_network = types::BitcoinNetwork::try_from(network).map_err(JsValue::from)?;
    let (create_wallet_result, bdk_wallet, initial_changeset) =
        build_create_wallet_result(mnemonic_str, network, address_type, account_id)?;

    ACTIVE_WALLET.with(|wallet_cell| wallet_cell.replace(Some(bdk_wallet)));
    ACTIVE_WALLET_NETWORK.with(|network_cell| network_cell.set(Some(bitcoin_network)));
    bump_active_wallet_generation();
    ACCUMULATED_CHANGESET.with(|changeset_cell| *changeset_cell.borrow_mut() = initial_changeset);
    EXTERNAL_DESCRIPTOR_FOR_LAB.with(|descriptor_cell| {
        *descriptor_cell.borrow_mut() = create_wallet_result.external_descriptor.clone()
    });
    INTERNAL_DESCRIPTOR_FOR_LAB.with(|descriptor_cell| {
        *descriptor_cell.borrow_mut() = create_wallet_result.internal_descriptor.clone()
    });

    serde_wasm_bindgen::to_value(&create_wallet_result).map_display_err_to_js()
}

/// Create a descriptor-wallet changeset without replacing `ACTIVE_WALLET`.
#[wasm_bindgen]
pub fn create_wallet_without_activating(
    mnemonic_str: &str,
    network: &str,
    address_type: &str,
    account_id: u32,
) -> Result<JsValue, JsValue> {
    let (create_wallet_result, _bdk_wallet, _initial_changeset) =
        build_create_wallet_result(mnemonic_str, network, address_type, account_id)?;
    serde_wasm_bindgen::to_value(&create_wallet_result).map_display_err_to_js()
}

/// Load a previously persisted wallet from descriptors and a changeset JSON.
///
/// The loaded wallet is watch-only. Signing exports install keys from the mnemonic for
/// that call, then clear them.
///
/// When `use_empty_chain` is true, the wallet is created fresh with the same descriptors
/// (ignoring `changeset_json`) so the next sync uses the correct chain genesis. The UI
/// uses this only as a **fallback** after a normal load fails (network/genesis mismatch or
/// unloadable changeset), not for every testnet load — otherwise switching networks would
/// discard persisted tx state. A changeset that only loads as testnet3 fails with
/// `Network mismatch`, so this fallback replaces it with an empty testnet4 chain.
/// For that fallback on testnet, BDK's Testnet4 matches
/// default Esplora. BDK's load returns None for an empty changeset, so we use create +
/// take_staged instead of load.
#[wasm_bindgen]
pub fn load_wallet(
    external_descriptor: &str,
    internal_descriptor: &str,
    network: &str,
    changeset_json: &str,
    use_empty_chain: bool,
) -> Result<JsValue, JsValue> {
    let bitcoin_network = types::BitcoinNetwork::try_from(network).map_err(JsValue::from)?;

    let (bdk_wallet, changeset) = wallet_session::open_wallet_from_descriptors(
        external_descriptor,
        internal_descriptor,
        bitcoin_network,
        changeset_json,
        use_empty_chain,
    )
    .map_err(JsValue::from)?;

    ACTIVE_WALLET.with(|wallet_cell| wallet_cell.replace(Some(bdk_wallet)));
    ACTIVE_WALLET_NETWORK.with(|network_cell| network_cell.set(Some(bitcoin_network)));
    bump_active_wallet_generation();
    ACCUMULATED_CHANGESET.with(|changeset_cell| *changeset_cell.borrow_mut() = changeset);
    EXTERNAL_DESCRIPTOR_FOR_LAB
        .with(|descriptor_cell| *descriptor_cell.borrow_mut() = external_descriptor.to_string());
    INTERNAL_DESCRIPTOR_FOR_LAB
        .with(|descriptor_cell| *descriptor_cell.borrow_mut() = internal_descriptor.to_string());

    Ok(JsValue::TRUE)
}

/// Reveal the next external address from the active wallet.
#[wasm_bindgen]
pub fn get_new_address() -> Result<String, JsValue> {
    let address = with_wallet_mut(wallet::get_new_address)?;
    accumulate_staged_changes();
    Ok(address)
}

/// Return the last revealed external address without incrementing the index.
#[wasm_bindgen]
pub fn get_current_address() -> Result<String, JsValue> {
    with_wallet(wallet::get_current_address)
}

/// Return the active wallet's balance as a `BalanceInfo` JsValue.
#[wasm_bindgen]
pub fn get_balance() -> Result<JsValue, JsValue> {
    let balance = with_wallet(wallet::get_balance)?;
    Ok(serde_wasm_bindgen::to_value(&balance)?)
}

/// External receive count and trailing unused gap for the loaded wallet.
#[wasm_bindgen]
pub fn get_external_receive_gap() -> Result<JsValue, JsValue> {
    let gap = with_wallet(wallet::external_receive_gap)?;
    Ok(serde_wasm_bindgen::to_value(&gap)?)
}

/// Height of the newest block the active wallet has synced.
#[wasm_bindgen]
pub fn get_local_chain_tip_height() -> Result<u32, JsValue> {
    with_wallet(wallet::local_chain_tip_height)
}

/// Export the full accumulated changeset as a JSON string.
///
/// This includes all changes since the wallet was created or loaded,
/// giving the frontend the complete state needed to reconstruct the wallet.
#[wasm_bindgen]
pub fn export_changeset() -> Result<String, JsValue> {
    accumulate_staged_changes();
    ACCUMULATED_CHANGESET.with(|changeset_cell| {
        wallet::serialize_changeset(&changeset_cell.borrow()).map_err(JsValue::from)
    })
}

// ---------------------------------------------------------------------------
// Sync & transaction wrappers
// ---------------------------------------------------------------------------
//
// Sync behavior: we rely on BDK for reorg/duplicate handling; empty update is
// safe (apply_update is all-or-nothing per call). Use full_scan after
// create/import; use sync_wallet for incremental updates.
// The sync module (sync::sync_wallet / full_scan_wallet) is used by tests with
// a mock BlockchainClient; the WASM entrypoints here use EsploraClient directly.

const PARALLEL_REQUESTS: usize = 5;
/// Full scan is bursty; lower concurrency reduces 429s on public Esplora hosts.
const FULL_SCAN_PARALLEL_REQUESTS: usize = 2;

fn to_js<T: serde::Serialize>(value: &T) -> Result<JsValue, JsValue> {
    serde_wasm_bindgen::to_value(value).map_display_err_to_js()
}

/// Sync the active wallet against an Esplora server (incremental).
///
/// Reveals external index 0 first when the receive UI would already show that
/// peeked address. Incremental sync only queries revealed scripts, so a funded
/// peek of index 0 would otherwise stay at a zero balance.
///
/// Returns a `SyncResult` with updated balance and changeset JSON.
#[wasm_bindgen]
pub async fn sync_wallet(esplora_url: &str) -> Result<JsValue, JsValue> {
    let esplora_client = esplora::EsploraClient::for_sync(esplora_url).map_err(JsValue::from)?;
    let wallet_generation = active_wallet_generation();

    let sync_request = with_wallet_mut(|wallet| {
        wallet::start_incremental_sync_request(wallet, current_unix_time())
    })?;

    use bdk_esplora::EsploraAsyncExt;
    let update: bdk_wallet::Update = esplora_client
        .inner()
        .sync(sync_request, PARALLEL_REQUESTS)
        .await
        .map_display_err_to_js()?
        .into();

    reject_sync_if_active_wallet_replaced(wallet_generation)?;
    apply_esplora_update_to_active_wallet(update)?;

    apply_esplora_anchor_reconcile_passes(&esplora_client, wallet_generation).await?;
    reject_sync_if_active_wallet_replaced(wallet_generation)?;

    accumulate_staged_changes();
    build_sync_result()
}

/// Post-sync reconcile after incremental `bdk_esplora` sync; runs the repair job
/// only when Esplora reports confirmed anchors for txs BDK still has unconfirmed.
///
/// See `docs/esplora-bdk-anchor-reconcile.md`.
const ANCHOR_RECONCILE_MAX_PASSES: usize = 2;

async fn apply_esplora_anchor_reconcile_passes(
    esplora_client: &esplora::EsploraClient,
    wallet_generation: u64,
) -> Result<(), JsValue> {
    for _ in 0..ANCHOR_RECONCILE_MAX_PASSES {
        reject_sync_if_active_wallet_replaced(wallet_generation)?;
        let unconfirmed_txids: Vec<_> =
            with_wallet(esplora_tx_anchor_reconcile::list_txids_for_anchor_reconcile)?
                .into_iter()
                .collect();
        if unconfirmed_txids.is_empty() {
            break;
        }

        let local_chain_tip = with_wallet(|wallet| wallet.local_chain().tip().clone())?;
        let Some(reconcile_update) =
            esplora_tx_anchor_reconcile::build_anchor_and_chain_reconcile_update(
                &local_chain_tip,
                esplora_client.inner(),
                &unconfirmed_txids,
            )
            .await
            .map_err(JsValue::from)?
        else {
            // `/tx` may still be incomplete on this pass while a later fetch (or the
            // stuck check) already sees a full confirmed anchor. Keep remaining passes
            // so we can apply once Esplora returns complete metadata.
            if stuck_esplora_confirmed_untrusted_receives(esplora_client)
                .await?
                .is_empty()
            {
                return Ok(());
            }
            continue;
        };

        reject_sync_if_active_wallet_replaced(wallet_generation)?;
        with_wallet_mut(|wallet| {
            sync::apply_update(wallet, reconcile_update).map_err(JsValue::from)
        })??;

        if stuck_esplora_confirmed_untrusted_receives(esplora_client)
            .await?
            .is_empty()
        {
            return Ok(());
        }
    }

    let stuck_txids = stuck_esplora_confirmed_untrusted_receives(esplora_client).await?;
    reject_sync_if_active_wallet_replaced(wallet_generation)?;
    if !stuck_txids.is_empty() {
        let pending_sats = with_wallet(|wallet| wallet.balance().untrusted_pending.to_sat())?;
        return Err(JsValue::from(CryptoError::Blockchain(format!(
            "Esplora-confirmed receives remain untrusted pending ({pending_sats} sats; txids: {}) after anchor+chain reconcile",
            stuck_txids
                .iter()
                .map(ToString::to_string)
                .collect::<Vec<_>>()
                .join(", "),
        ))));
    }

    Ok(())
}

async fn stuck_esplora_confirmed_untrusted_receives(
    esplora_client: &esplora::EsploraClient,
) -> Result<Vec<Txid>, JsValue> {
    let unconfirmed_unspent_txids =
        with_wallet(esplora_tx_anchor_reconcile::unconfirmed_unspent_txids)?;
    let unconfirmed_unspent_txids: Vec<_> = unconfirmed_unspent_txids.into_iter().collect();
    esplora_tx_anchor_reconcile::filter_esplora_confirmed_txids(
        esplora_client.inner(),
        &unconfirmed_unspent_txids,
    )
    .await
    .map_err(JsValue::from)
}

/// Full scan the active wallet against an Esplora server.
///
/// Use after wallet creation or import to discover historical transactions.
/// Returns a `SyncResult` with updated balance and changeset JSON.
#[wasm_bindgen]
pub async fn full_scan_wallet(esplora_url: &str, stop_gap: usize) -> Result<JsValue, JsValue> {
    let esplora_client =
        esplora::EsploraClient::for_full_scan(esplora_url).map_err(JsValue::from)?;
    let wallet_generation = active_wallet_generation();

    let scan_request = with_wallet(|wallet| wallet.start_full_scan_at(current_unix_time()))?;

    use bdk_esplora::EsploraAsyncExt;
    let update: bdk_wallet::Update = esplora_client
        .inner()
        .full_scan(scan_request, stop_gap, FULL_SCAN_PARALLEL_REQUESTS)
        .await
        .map_display_err_to_js()?
        .into();

    reject_sync_if_active_wallet_replaced(wallet_generation)?;
    apply_esplora_update_to_active_wallet(update)?;

    accumulate_staged_changes();
    build_sync_result()
}

fn active_wallet_generation() -> u64 {
    ACTIVE_WALLET_GENERATION.with(Cell::get)
}

fn bump_active_wallet_generation() {
    ACTIVE_WALLET_GENERATION.with(|generation| {
        generation.set(generation.get().wrapping_add(1));
    });
}

fn reject_sync_if_active_wallet_replaced(captured_generation: u64) -> Result<(), JsValue> {
    if active_wallet_generation() == captured_generation {
        return Ok(());
    }
    Err(JsValue::from(CryptoError::SyncSuperseded(
        "On-chain sync was discarded because the loaded wallet changed".to_string(),
    )))
}

fn apply_esplora_update_to_active_wallet(update: bdk_wallet::Update) -> Result<(), JsValue> {
    let app_network = ACTIVE_WALLET_NETWORK.with(Cell::get);
    with_wallet_mut(|wallet| {
        sync::apply_esplora_update(wallet, app_network, update).map_err(JsValue::from)
    })?
}

fn build_sync_result() -> Result<JsValue, JsValue> {
    let balance = with_wallet(wallet::get_balance)?;
    let changeset_json = export_changeset()?;
    let sync_result = types::SyncResult {
        balance,
        changeset_json,
    };
    to_js(&sync_result)
}

/// Return all unspent wallet outputs for coin control listing.
#[wasm_bindgen]
pub fn list_wallet_utxos() -> Result<JsValue, JsValue> {
    let utxos = with_wallet(wallet::list_wallet_utxos)?;
    serde_wasm_bindgen::to_value(&utxos).map_display_err_to_js()
}

/// Prepare an on-chain send: applies dust UX clamp; change-free bump only when
/// `apply_change_free_bump` is true (after user confirms in the UI).
/// Returns JSON including `change_free_bump_available`, `change_free_max_sats`.
/// Optional `selected_outpoints_json`: JSON array of `{ txid, vout }` for manual coin control.
#[wasm_bindgen]
pub fn prepare_onchain_send_transaction(
    to_address: &str,
    amount_sats: u64,
    fee_rate_sat_per_vb: f64,
    network: &str,
    apply_change_free_bump: bool,
    selected_outpoints_json: Option<String>,
) -> Result<JsValue, JsValue> {
    let bitcoin_network = types::BitcoinNetwork::try_from(network).map_err(JsValue::from)?;
    let parsed_outpoints =
        transaction::parse_selected_outpoints_json(selected_outpoints_json.as_deref())
            .map_err(JsValue::from)?;
    let outcome = with_wallet_mut(|wallet| {
        let selected_slice = parsed_outpoints.as_deref();
        transaction::prepare_onchain_send(
            wallet,
            to_address,
            amount_sats,
            fee_rate_sat_per_vb,
            bitcoin_network.into(),
            apply_change_free_bump,
            selected_slice,
        )
    })?
    .map_err(JsValue::from)?;

    accumulate_staged_changes();
    serde_wasm_bindgen::to_value(&outcome).map_display_err_to_js()
}

/// Build a transaction from the active wallet.
///
/// Returns the PSBT serialized as a base64 string.
/// Prefer [`prepare_onchain_send_transaction`] for UX adjustments; this uses the same preparation
/// and returns only the PSBT string.
#[wasm_bindgen]
pub fn build_transaction(
    to_address: &str,
    amount_sats: u64,
    fee_rate_sat_per_vb: f64,
    network: &str,
) -> Result<String, JsValue> {
    let bitcoin_network = types::BitcoinNetwork::try_from(network).map_err(JsValue::from)?;
    let outcome = with_wallet_mut(|wallet| {
        transaction::prepare_onchain_send(
            wallet,
            to_address,
            amount_sats,
            fee_rate_sat_per_vb,
            bitcoin_network.into(),
            false,
            None,
        )
    })?
    .map_err(JsValue::from)?;

    accumulate_staged_changes();
    Ok(outcome.psbt_base64)
}

/// Sign a PSBT and return the finalized PSBT plus the raw transaction.
/// Does not broadcast and does not insert the transaction into the wallet.
#[wasm_bindgen]
pub fn sign_funding_psbt(
    psbt_base64: &str,
    mnemonic: &str,
    address_type: &str,
    account_id: u32,
) -> Result<JsValue, JsValue> {
    let signed = with_active_wallet_signing_keys(mnemonic, address_type, account_id, |wallet| {
        transaction::sign_funding_psbt(wallet, psbt_base64)
    })?;
    serde_wasm_bindgen::to_value(&signed).map_display_err_to_js()
}

/// Mark a funding transaction as unconfirmed in the on-chain wallet after Bark accepted it.
#[wasm_bindgen]
pub fn apply_unconfirmed_funding_transaction(
    raw_tx_hex: &str,
    last_seen_unix_seconds: u64,
) -> Result<(), JsValue> {
    with_wallet_mut(|wallet| {
        transaction::apply_unconfirmed_funding_transaction(
            wallet,
            raw_tx_hex,
            last_seen_unix_seconds,
        )
    })?
    .map_err(JsValue::from)?;
    accumulate_staged_changes();
    Ok(())
}

/// Sign a BIP-431 Pay-to-Anchor child for a Bark emergency-exit parent.
///
/// Returns the signed raw transaction hex. Does not insert it into the wallet.
#[wasm_bindgen]
pub fn sign_p2a_cpfp_child(
    parent_tx_hex: &str,
    effective_fee_rate_sat_per_vb: f64,
    mnemonic: &str,
    address_type: &str,
    account_id: u32,
) -> Result<String, JsValue> {
    let signed = with_active_wallet_signing_keys(mnemonic, address_type, account_id, |wallet| {
        p2a_cpfp::sign_p2a_cpfp_child(wallet, parent_tx_hex, effective_fee_rate_sat_per_vb)
    });
    accumulate_staged_changes();
    signed
}

/// Sign a PSBT and extract the finalized transaction.
///
/// Takes a PSBT as base64 string, returns the signed raw transaction as hex.
#[wasm_bindgen]
pub fn sign_and_extract_transaction(
    psbt_base64: &str,
    mnemonic: &str,
    address_type: &str,
    account_id: u32,
) -> Result<String, JsValue> {
    let mut psbt: bitcoin::Psbt = psbt_base64
        .parse()
        .map_err(|e: bitcoin::psbt::PsbtParseError| JsValue::from_str(&e.to_string()))?;

    with_active_wallet_signing_keys(mnemonic, address_type, account_id, |wallet| {
        transaction::sign_transaction(wallet, &mut psbt)
    })?;

    let tx = transaction::extract_transaction(psbt).map_err(JsValue::from)?;
    Ok(bitcoin::consensus::encode::serialize_hex(&tx))
}

/// Broadcast a signed transaction via an Esplora server.
///
/// Takes the raw transaction hex and Esplora URL, returns the txid string.
#[wasm_bindgen]
pub async fn broadcast_transaction(raw_tx_hex: &str, esplora_url: &str) -> Result<String, JsValue> {
    let tx_bytes = bitcoin::consensus::encode::deserialize_hex::<bitcoin::Transaction>(raw_tx_hex)
        .map_display_err_to_js()?;

    let esplora_client = esplora::EsploraClient::for_sync(esplora_url).map_err(JsValue::from)?;

    use crate::blockchain::BlockchainClient;
    let txid = esplora_client
        .broadcast(&tx_bytes)
        .await
        .map_err(JsValue::from)?;

    Ok(txid.to_string())
}

/// Return all wallet transactions as a JSON array of `TransactionDetails`.
#[wasm_bindgen]
pub fn get_transaction_list() -> Result<JsValue, JsValue> {
    let tx_list = with_wallet(wallet::get_transaction_list)?;
    to_js(&tx_list)
}

// ---------------------------------------------------------------------------
// Lab build and sign (wallet-based, PSBT path)
// ---------------------------------------------------------------------------

/// Inputs for [`build_and_sign_lab_transaction`]. The WASM export receives this as one object.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildAndSignLabTransactionParams {
    pub utxos_json: String,
    pub to_address: String,
    pub amount_sats: u64,
    pub fee_rate_sat_per_vb: f64,
    pub change_address: String,
    pub apply_change_free_bump: bool,
    pub mnemonic: String,
    pub address_type: String,
    pub account_id: u32,
}

/// Build and sign a lab transaction using BDK's add_foreign_utxo.
/// Returns JSON including dust UX fields (see [`lab_psbt::LabPrepareSendOutcome`]).
pub fn build_and_sign_lab_transaction(
    params: BuildAndSignLabTransactionParams,
) -> Result<JsValue, JsValue> {
    let external_descriptor =
        EXTERNAL_DESCRIPTOR_FOR_LAB.with(|descriptor_cell| descriptor_cell.borrow().clone());
    let internal_descriptor =
        INTERNAL_DESCRIPTOR_FOR_LAB.with(|descriptor_cell| descriptor_cell.borrow().clone());
    if external_descriptor.is_empty() || internal_descriptor.is_empty() {
        return Err(wasm_crypto_error(
            CODE_WALLET_NOT_LOADED_FOR_LAB,
            MSG_WALLET_NOT_LOADED_FOR_LAB,
        ));
    }

    let lab_prepare_outcome = with_active_wallet_signing_keys(
        &params.mnemonic,
        &params.address_type,
        params.account_id,
        |wallet| {
            lab_psbt::prepare_build_and_sign_lab_transaction(
                wallet,
                &params.utxos_json,
                &params.to_address,
                params.amount_sats,
                params.fee_rate_sat_per_vb,
                &params.change_address,
                params.apply_change_free_bump,
            )
        },
    )?;
    serde_wasm_bindgen::to_value(&lab_prepare_outcome).map_display_err_to_js()
}

#[wasm_bindgen(js_name = build_and_sign_lab_transaction)]
pub fn build_and_sign_lab_transaction_from_js(params: JsValue) -> Result<JsValue, JsValue> {
    let params: BuildAndSignLabTransactionParams =
        serde_wasm_bindgen::from_value(params).map_display_err_to_js()?;
    build_and_sign_lab_transaction(params)
}

/// Unsigned lab PSBT draft for preview before signing (dust / change-free metadata only).
#[wasm_bindgen]
pub fn draft_lab_psbt_transaction(
    utxos_json: &str,
    to_address: &str,
    amount_sats: u64,
    fee_rate_sat_per_vb: f64,
    change_address: &str,
    apply_change_free_bump: bool,
) -> Result<JsValue, JsValue> {
    let external_descriptor =
        EXTERNAL_DESCRIPTOR_FOR_LAB.with(|descriptor_cell| descriptor_cell.borrow().clone());
    let internal_descriptor =
        INTERNAL_DESCRIPTOR_FOR_LAB.with(|descriptor_cell| descriptor_cell.borrow().clone());
    if external_descriptor.is_empty() || internal_descriptor.is_empty() {
        return Err(wasm_crypto_error(
            CODE_WALLET_NOT_LOADED_FOR_LAB,
            MSG_WALLET_NOT_LOADED_FOR_LAB,
        ));
    }

    let lab_draft_outcome = with_wallet_mut(|wallet| {
        lab_psbt::prepare_lab_psbt_draft(
            wallet,
            utxos_json,
            to_address,
            amount_sats,
            fee_rate_sat_per_vb,
            change_address,
            apply_change_free_bump,
        )
    })?;
    let outcome = lab_draft_outcome.map_err_to_js()?;
    serde_wasm_bindgen::to_value(&outcome).map_display_err_to_js()
}

/// Return the first internal address for lab change outputs.
#[wasm_bindgen]
pub fn get_lab_change_address() -> Result<String, JsValue> {
    let internal_descriptor =
        INTERNAL_DESCRIPTOR_FOR_LAB.with(|descriptor_cell| descriptor_cell.borrow().clone());
    if internal_descriptor.is_empty() {
        return Err(wasm_crypto_error(
            CODE_WALLET_NOT_LOADED_FOR_LAB,
            MSG_WALLET_NOT_LOADED_FOR_LAB,
        ));
    }
    with_wallet(|wallet| {
        wallet
            .peek_address(KeychainKind::Internal, 0)
            .address
            .to_string()
    })
}

// ---------------------------------------------------------------------------
// Lab entity wallet (ephemeral BDK, no ACTIVE_WALLET)
// ---------------------------------------------------------------------------

/// Create a simulated lab-entity wallet from mnemonic. Does not touch the active user wallet.
#[wasm_bindgen]
pub fn create_lab_entity_wallet(
    mnemonic_str: &str,
    network: &str,
    address_type: &str,
    account_id: u32,
) -> Result<JsValue, JsValue> {
    let bitcoin_network = types::BitcoinNetwork::try_from(network).map_err(JsValue::from)?;
    let address_type_enum = types::AddressType::try_from(address_type).map_err(JsValue::from)?;
    let entity_wallet_result = lab_entity_wallet::create_lab_entity_wallet(
        mnemonic_str,
        bitcoin_network,
        address_type_enum,
        account_id,
    )
    .map_err(JsValue::from)?;
    serde_wasm_bindgen::to_value(&entity_wallet_result).map_display_err_to_js()
}

/// Last revealed external address for mining coinbase to a lab entity.
#[wasm_bindgen]
pub fn lab_entity_get_current_external_address(
    mnemonic_str: &str,
    changeset_json: &str,
    network: &str,
    address_type: &str,
    account_id: u32,
) -> Result<String, JsValue> {
    let bitcoin_network = types::BitcoinNetwork::try_from(network).map_err(JsValue::from)?;
    let address_type_enum = types::AddressType::try_from(address_type).map_err(JsValue::from)?;
    lab_entity_wallet::lab_entity_get_current_external_address(
        mnemonic_str,
        changeset_json,
        bitcoin_network,
        address_type_enum,
        account_id,
    )
    .map_err(JsValue::from)
}

/// Reveal next external address; returns JSON `{ address, changeset_json }`.
#[wasm_bindgen]
pub fn lab_entity_reveal_next_external_address(
    mnemonic_str: &str,
    changeset_json: &str,
    network: &str,
    address_type: &str,
    account_id: u32,
) -> Result<JsValue, JsValue> {
    let bitcoin_network = types::BitcoinNetwork::try_from(network).map_err(JsValue::from)?;
    let address_type_enum = types::AddressType::try_from(address_type).map_err(JsValue::from)?;
    let (address, changeset_json) = lab_entity_wallet::lab_entity_reveal_next_external_address(
        mnemonic_str,
        changeset_json,
        bitcoin_network,
        address_type_enum,
        account_id,
    )
    .map_err(JsValue::from)?;
    #[derive(serde::Serialize)]
    struct RevealResult {
        address: String,
        changeset_json: String,
    }
    serde_wasm_bindgen::to_value(&RevealResult {
        address,
        changeset_json,
    })
    .map_display_err_to_js()
}

/// Draft an unsigned lab PSBT for a lab entity (dust / change-free metadata; no persisted changes).
#[wasm_bindgen]
#[allow(clippy::too_many_arguments)] // wasm_bindgen exposes a flat JS API; arity stays fixed for WASM ABI.
pub fn lab_entity_draft_psbt_transaction(
    mnemonic_str: &str,
    changeset_json: &str,
    network: &str,
    address_type: &str,
    account_id: u32,
    utxos_json: &str,
    to_address: &str,
    amount_sats: u64,
    fee_rate_sat_per_vb: f64,
) -> Result<JsValue, JsValue> {
    let bitcoin_network = types::BitcoinNetwork::try_from(network).map_err(JsValue::from)?;
    let address_type_enum = types::AddressType::try_from(address_type).map_err(JsValue::from)?;
    let draft_psbt_result = lab_entity_wallet::lab_entity_draft_psbt_transaction(
        lab_entity_wallet::LabEntityDraftArgs {
            mnemonic: mnemonic_str,
            changeset_json,
            network: bitcoin_network,
            address_type: address_type_enum,
            account_id,
            utxos_json,
            to_address,
            amount_sats,
            fee_rate_sat_per_vb,
        },
    )
    .map_err(JsValue::from)?;
    serde_wasm_bindgen::to_value(&draft_psbt_result).map_display_err_to_js()
}

/// Build and sign a lab mempool tx for a lab entity. Returns JSON including updated `changeset_json`.
#[wasm_bindgen]
#[allow(clippy::too_many_arguments)] // wasm_bindgen exposes a flat JS API; arity stays fixed for WASM ABI.
pub fn lab_entity_build_and_sign_transaction(
    mnemonic_str: &str,
    changeset_json: &str,
    network: &str,
    address_type: &str,
    account_id: u32,
    utxos_json: &str,
    to_address: &str,
    amount_sats: u64,
    fee_rate_sat_per_vb: f64,
    apply_change_free_bump: bool,
) -> Result<JsValue, JsValue> {
    let bitcoin_network = types::BitcoinNetwork::try_from(network).map_err(JsValue::from)?;
    let address_type_enum = types::AddressType::try_from(address_type).map_err(JsValue::from)?;
    let build_sign_result = lab_entity_wallet::lab_entity_build_and_sign_transaction(
        lab_entity_wallet::LabEntityBuildSignArgs {
            mnemonic: mnemonic_str,
            changeset_json,
            network: bitcoin_network,
            address_type: address_type_enum,
            account_id,
            utxos_json,
            to_address,
            amount_sats,
            fee_rate_sat_per_vb,
            apply_change_free_bump,
        },
    )
    .map_err(JsValue::from)?;
    serde_wasm_bindgen::to_value(&build_sign_result).map_display_err_to_js()
}

// ---------------------------------------------------------------------------
// Ephemeral wallet session (no ACTIVE_WALLET; see wallet_session.rs)
// ---------------------------------------------------------------------------

#[wasm_bindgen]
pub struct WalletSession {
    session: wallet_session::WalletSession,
}

#[wasm_bindgen]
impl WalletSession {
    #[wasm_bindgen(constructor)]
    pub fn new(
        external_descriptor: &str,
        internal_descriptor: &str,
        network: &str,
        changeset_json: &str,
        use_empty_chain: bool,
    ) -> Result<WalletSession, JsValue> {
        let bitcoin_network = types::BitcoinNetwork::try_from(network).map_err(JsValue::from)?;
        let session = wallet_session::WalletSession::open(
            external_descriptor,
            internal_descriptor,
            bitcoin_network,
            changeset_json,
            use_empty_chain,
        )
        .map_err(JsValue::from)?;
        Ok(WalletSession { session })
    }

    pub fn get_balance(&self) -> Result<JsValue, JsValue> {
        let balance = self.session.get_balance();
        serde_wasm_bindgen::to_value(&balance).map_display_err_to_js()
    }

    pub fn export_changeset(&mut self) -> Result<String, JsValue> {
        self.session.export_changeset().map_err(JsValue::from)
    }
}

/// Local confirmed credit on a copy of the persisted wallet. Does not broadcast and does not
/// replace `ACTIVE_WALLET`. Dev builds use this so end-to-end tests can show a known balance.
#[wasm_bindgen]
pub fn changeset_with_synthetic_confirmed_receive(
    external_descriptor: &str,
    internal_descriptor: &str,
    network: &str,
    changeset_json: &str,
    amount_sats: u64,
) -> Result<String, JsValue> {
    let bitcoin_network = types::BitcoinNetwork::try_from(network).map_err(JsValue::from)?;
    let mut session = wallet_session::WalletSession::open(
        external_descriptor,
        internal_descriptor,
        bitcoin_network,
        changeset_json,
        false,
    )
    .map_err(JsValue::from)?;
    session
        .stage_synthetic_confirmed_receive(amount_sats)
        .map_err(JsValue::from)?;
    session.export_changeset().map_err(JsValue::from)
}
