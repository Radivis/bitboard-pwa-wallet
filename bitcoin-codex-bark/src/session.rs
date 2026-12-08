use std::cell::{Cell, RefCell};
use std::collections::HashSet;
use std::sync::Arc;

use bip39::Mnemonic;
use bitcoin::Network;
use serde::Serialize;
use wasm_bindgen::prelude::*;

use crate::receive_count::{
    ReceiveCountMovement, ReceiveCountMovementStatus, ReceiveCountVtxo,
    incoming_payment_count_on_pubkey,
};

use crate::board::clear_prepared_board_funding;
use crate::record_store::SharedRecordStore;
use crate::recovery_open::{RecoveryOpen, wallet_open_args};
use crate::refresh::{
    BARK_REFRESH_EXIT_BLOCKED, BARK_REFRESH_IDLE, BARK_REFRESH_WARNING,
    DUST_CONSOLIDATION_REJECTION_ATTEMPTS, dust_total_meets_vtxo_dust, next_refresh_schedule_json,
    payable_dust_indexes, refresh_status_after_dust_consolidation, refresh_status_after_schedule,
    refresh_status_for_pending_round, should_schedule_delegated_refresh,
    should_schedule_dust_consolidation, vtxo_is_inside_refresh_expiry_window,
};
use crate::sync_gate::BarkSessionSyncGate;
use crate::{
    BARK_MAINNET_ESPLORA_URL, BARK_MAINNET_SERVER_URL, BARK_SIGNET_ESPLORA_URL,
    BARK_SIGNET_SERVER_URL,
};

thread_local! {
    static ACTIVE_WALLET: RefCell<Option<bark::Wallet>> = const { RefCell::new(None) };
    static ACTIVE_RECORD_STORE: RefCell<Option<SharedRecordStore>> = const { RefCell::new(None) };
    static SESSION_SYNC_GATE: RefCell<BarkSessionSyncGate> =
        const { RefCell::new(BarkSessionSyncGate::new()) };
    static ACTIVE_BITCOIN_NETWORK: Cell<Option<Network>> = const { Cell::new(None) };
}

/// Zeros the mnemonic phrase once the seed has been derived.
struct MnemonicPlaintext(String);

impl Drop for MnemonicPlaintext {
    fn drop(&mut self) {
        let mut bytes = std::mem::take(&mut self.0).into_bytes();
        bytes.fill(0);
        std::hint::black_box(bytes);
    }
}

fn bark_user_agent() -> String {
    format!("bitcoin-codex/{}", env!("CARGO_PKG_VERSION"))
}

fn parse_open_network(network: &str) -> Result<Network, String> {
    match network {
        "signet" => Ok(Network::Signet),
        "mainnet" => Ok(Network::Bitcoin),
        other => Err(format!("Bark network {other} is not supported")),
    }
}

fn session_endpoints(network: Network) -> Result<(&'static str, &'static str), String> {
    match network {
        Network::Signet => Ok((BARK_SIGNET_SERVER_URL, BARK_SIGNET_ESPLORA_URL)),
        Network::Bitcoin => Ok((BARK_MAINNET_SERVER_URL, BARK_MAINNET_ESPLORA_URL)),
        _ => Err(format!("Bark network {network:?} is not supported")),
    }
}

fn config_for_endpoints(
    network: Network,
    server_address: String,
    esplora_address: String,
) -> bark::Config {
    // A struct update would copy deprecated `server_access_token`.
    // `network_default` already sets that field to None.
    let mut config = bark::Config::network_default(network);
    config.server_address = server_address;
    config.esplora_address = Some(esplora_address);
    config.user_agent = Some(bark_user_agent());
    config
}

fn config_for_network(network: Network) -> Result<bark::Config, String> {
    let (server_address, esplora_address) = session_endpoints(network)?;
    Ok(config_for_endpoints(
        network,
        server_address.to_owned(),
        esplora_address.to_owned(),
    ))
}

fn remember_session_network(network: Network) {
    ACTIVE_BITCOIN_NETWORK.with(|slot| slot.set(Some(network)));
}

fn clear_session_network() {
    ACTIVE_BITCOIN_NETWORK.with(|slot| slot.set(None));
}

pub(crate) fn session_bitcoin_network() -> Result<Network, String> {
    ACTIVE_BITCOIN_NETWORK.with(|slot| {
        slot.get()
            .ok_or_else(|| "Bark session is not open".to_owned())
    })
}

fn store_wallet(wallet: bark::Wallet) -> Result<(), String> {
    ACTIVE_WALLET.with(|wallet_cell| {
        let mut slot = wallet_cell
            .try_borrow_mut()
            .map_err(|_| "Bark session is already borrowed".to_owned())?;
        slot.take();
        *slot = Some(wallet);
        Ok(())
    })
}

fn install_record_store(store: SharedRecordStore) -> Result<(), String> {
    ACTIVE_RECORD_STORE.with(|slot| {
        let mut current = slot
            .try_borrow_mut()
            .map_err(|_| "Bark record store is already borrowed".to_owned())?;
        current.take();
        *current = Some(store);
        Ok(())
    })
}

fn clear_record_store() {
    ACTIVE_RECORD_STORE.with(|slot| {
        if let Ok(mut current) = slot.try_borrow_mut() {
            current.take();
        }
    });
}

fn export_active_record_envelope() -> Result<String, String> {
    ACTIVE_RECORD_STORE.with(|slot| {
        let current = slot
            .try_borrow()
            .map_err(|_| "Bark record store is already borrowed".to_owned())?;
        let store = current
            .as_ref()
            .ok_or_else(|| "Bark session is not open".to_owned())?;
        store.export_encoded_envelope()
    })
}

async fn open_network_session(
    mnemonic_plaintext: String,
    network: Network,
    record_envelope: String,
    config: bark::Config,
) -> Result<String, String> {
    let seed = {
        let mnemonic_guard = MnemonicPlaintext(mnemonic_plaintext);
        let parsed_mnemonic =
            Mnemonic::parse(mnemonic_guard.0.as_str()).map_err(|err| err.to_string())?;
        bark::WalletSeed::new_from_mnemonic(network, &parsed_mnemonic)
    };

    let store = if record_envelope.is_empty() {
        SharedRecordStore::empty()
    } else {
        SharedRecordStore::from_encoded_envelope(&record_envelope)?
    };

    install_record_store(store.clone())?;
    let recovery_open = RecoveryOpen::begin(&store)?;
    let persister = Arc::new(bark::persist::adaptor::StorageAdaptorWrapper::new(
        store.clone(),
    ));
    let opened = bark::Wallet::open(
        network,
        seed,
        config,
        wallet_open_args(persister, Some(recovery_open.callback())),
    )
    .await;
    let wallet = match opened {
        Ok(wallet) => wallet,
        Err(err) => {
            clear_record_store();
            clear_session_network();
            return Err(format!("{err:#}"));
        }
    };
    if let Err(err) = recovery_open.finish(&store) {
        clear_record_store();
        clear_session_network();
        return Err(err);
    }

    let fingerprint = wallet.fingerprint().to_string();
    if let Err(err) = store_wallet(wallet) {
        clear_record_store();
        clear_session_network();
        return Err(err);
    }
    remember_session_network(network);
    clear_session_sync_gate();
    Ok(fingerprint)
}

fn clear_session_sync_gate() {
    SESSION_SYNC_GATE.with(|gate| gate.borrow_mut().clear());
    crate::exit_seizure::clear_exit_chain_notices();
    crate::swept_vtxo_mark_hold::release();
}

fn mark_session_synced() {
    SESSION_SYNC_GATE.with(|gate| gate.borrow_mut().mark_synced());
}

pub(crate) fn require_session_synced() -> Result<(), String> {
    SESSION_SYNC_GATE.with(|gate| gate.borrow().require_synced().map_err(str::to_owned))
}

fn drop_active_wallet() -> Result<(), String> {
    ACTIVE_WALLET.with(|wallet_cell| -> Result<(), String> {
        let mut slot = wallet_cell
            .try_borrow_mut()
            .map_err(|_| "Bark session is already borrowed".to_owned())?;
        slot.take();
        Ok(())
    })?;
    clear_record_store();
    clear_session_network();
    clear_session_sync_gate();
    clear_prepared_board_funding();
    Ok(())
}

/// Opens or creates a Bark wallet for `signet` or `mainnet` on the in-memory record store.
///
/// `record_envelope` is empty when this network has no encrypted envelope yet.
/// The custom persister is set, so Bark does not open IndexedDB.
#[wasm_bindgen]
pub async fn bark_open_session(
    mnemonic: String,
    network: String,
    record_envelope: String,
) -> Result<String, JsValue> {
    let bitcoin_network = parse_open_network(&network).map_err(|err| JsValue::from_str(&err))?;
    let config = config_for_network(bitcoin_network).map_err(|err| JsValue::from_str(&err))?;
    open_network_session(mnemonic, bitcoin_network, record_envelope, config)
        .await
        .map_err(|err| JsValue::from_str(&err))
}

/// Opens a Bark wallet on bitcoin regtest against caller-supplied URLs.
///
/// Playwright calls this only when `VITE_E2E_BARK_REGTEST` is set. Signet and
/// Mainnet stay on [`bark_open_session`] and the public Second endpoints.
#[wasm_bindgen]
pub async fn bark_open_regtest_session(
    mnemonic: String,
    record_envelope: String,
    server_url: String,
    esplora_url: String,
) -> Result<String, JsValue> {
    if server_url.trim().is_empty() || esplora_url.trim().is_empty() {
        return Err(JsValue::from_str(
            "Bark regtest requires a server URL and an Esplora URL",
        ));
    }
    let config = config_for_endpoints(Network::Regtest, server_url, esplora_url);
    open_network_session(mnemonic, Network::Regtest, record_envelope, config)
        .await
        .map_err(|err| JsValue::from_str(&err))
}

/// Exports the open network's record envelope. Plaintext stays in this worker.
/// Refuses while an envelope edit is still uncommitted.
#[wasm_bindgen]
pub fn bark_export_record_envelope() -> Result<String, JsValue> {
    if envelope_export_is_blocked() {
        return Err(JsValue::from_str(
            "Bark envelope export is waiting for an uncommitted edit",
        ));
    }
    export_active_record_envelope().map_err(|err| JsValue::from_str(&err))
}

fn envelope_export_is_blocked() -> bool {
    if crate::swept_vtxo_mark_hold::is_held() {
        return true;
    }
    ACTIVE_RECORD_STORE.with(|slot| {
        slot.try_borrow()
            .ok()
            .and_then(|current| {
                current
                    .as_ref()
                    .map(|store| store.envelope_export_is_held())
            })
            .unwrap_or(false)
    })
}

/// Persists a checkpoint, exit row, or exit child before that Bark write returns.
/// The hook receives the encoded envelope and must return a promise. It must not
/// call back into this module.
#[wasm_bindgen]
pub fn bark_set_durable_record_flush_hook(hook: js_sys::Function) {
    crate::record_store::set_process_durable_flush_hook(hook.clone());
    ACTIVE_RECORD_STORE.with(|slot| {
        let Ok(current) = slot.try_borrow() else {
            return;
        };
        if let Some(store) = current.as_ref() {
            store.install_js_durable_flush_hook(hook);
        }
    });
}

/// Drops the in-memory wallet and record store.
#[wasm_bindgen]
pub fn bark_close_session() -> Result<(), JsValue> {
    drop_active_wallet().map_err(|err| JsValue::from_str(&err))
}

pub(crate) fn take_active_wallet() -> Result<bark::Wallet, String> {
    ACTIVE_WALLET.with(|wallet_cell| {
        let mut slot = wallet_cell
            .try_borrow_mut()
            .map_err(|_| "Bark session is already borrowed".to_owned())?;
        slot.take()
            .ok_or_else(|| "Bark session is not open".to_owned())
    })
}

pub(crate) fn finish_wallet_operation<T>(
    wallet: bark::Wallet,
    operation_result: Result<T, String>,
) -> Result<T, String> {
    let restore_result = store_wallet(wallet);
    match (operation_result, restore_result) {
        (Ok(value), Ok(())) => Ok(value),
        (Err(operation_error), _) => Err(operation_error),
        (Ok(_), Err(restore_error)) => Err(restore_error),
    }
}

/// Takes the open wallet, runs `operation`, and stores the wallet again.
/// Does not wait for `bark_sync`, which needs the Ark server, so emergency exits
/// work while that server is unreachable.
pub(crate) async fn run_with_open_wallet<T, F>(operation: F) -> Result<T, JsValue>
where
    F: AsyncFnOnce(&bark::Wallet) -> Result<T, String>,
{
    let wallet = take_active_wallet().map_err(|err| JsValue::from_str(&err))?;
    let operation_result = operation(&wallet).await;
    finish_wallet_operation(wallet, operation_result).map_err(|err| JsValue::from_str(&err))
}

pub(crate) fn bark_error(err: impl std::fmt::Display) -> String {
    format!("{err:#}")
}

/// Address and key index from `Wallet::new_address_with_index`.
#[wasm_bindgen]
pub struct BarkRevealedReceiveAddress {
    address: String,
    index: u32,
}

#[wasm_bindgen]
impl BarkRevealedReceiveAddress {
    #[wasm_bindgen(getter)]
    pub fn address(&self) -> String {
        self.address.clone()
    }

    #[wasm_bindgen(getter)]
    pub fn index(&self) -> u32 {
        self.index
    }
}

/// Peeks an already stored receive key. Does not derive or store a new key.
#[wasm_bindgen]
pub async fn bark_peek_receive_address(index: u32) -> Result<String, JsValue> {
    let wallet = take_active_wallet().map_err(|err| JsValue::from_str(&err))?;
    let operation_result = async {
        let address = wallet.peek_address(index).await.map_err(bark_error)?;
        Ok(address.to_string())
    }
    .await;
    finish_wallet_operation(wallet, operation_result).map_err(|err| JsValue::from_str(&err))
}

/// Receives on the receive key at `index`.
///
/// Reads the local wallet. A spent payment still counts. Change counts. A
/// same-value renewal, and a movement that is not successful, do not.
#[wasm_bindgen]
pub async fn bark_receive_payment_count(index: u32) -> Result<String, JsValue> {
    let wallet = take_active_wallet().map_err(|err| JsValue::from_str(&err))?;
    let operation_result = async {
        let address = wallet.peek_address(index).await.map_err(bark_error)?;
        let vtxos = wallet.all_vtxos().await.map_err(bark_error)?;
        let movements = wallet.history().await.map_err(bark_error)?;
        let counted_vtxos = vtxos.iter().map(receive_count_vtxo).collect::<Vec<_>>();
        let counted_movements = movements
            .iter()
            .map(receive_count_movement)
            .collect::<Vec<_>>();
        let receive_count = incoming_payment_count_on_pubkey(
            &counted_vtxos,
            &counted_movements,
            &address.policy().user_pubkey().to_string(),
        );
        serde_json::to_string(&BarkReceivePaymentCountJson { receive_count })
            .map_err(|err| err.to_string())
    }
    .await;
    finish_wallet_operation(wallet, operation_result).map_err(|err| JsValue::from_str(&err))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BarkReceivePaymentCountJson {
    receive_count: u32,
}

fn receive_count_vtxo(vtxo: &bark::WalletVtxo) -> ReceiveCountVtxo {
    ReceiveCountVtxo {
        id: vtxo.vtxo.id().to_string(),
        amount_sats: vtxo.vtxo.amount().to_sat(),
        user_pubkey: vtxo.vtxo.user_pubkey().to_string(),
    }
}

fn receive_count_movement(movement: &bark::movement::Movement) -> ReceiveCountMovement {
    ReceiveCountMovement {
        status: receive_count_status(movement.status),
        input_vtxo_ids: movement
            .input_vtxos
            .iter()
            .map(ToString::to_string)
            .collect(),
        output_vtxo_ids: movement
            .output_vtxos
            .iter()
            .map(ToString::to_string)
            .collect(),
    }
}

fn receive_count_status(status: bark::movement::MovementStatus) -> ReceiveCountMovementStatus {
    match status {
        bark::movement::MovementStatus::Pending => ReceiveCountMovementStatus::Pending,
        bark::movement::MovementStatus::Successful => ReceiveCountMovementStatus::Successful,
        bark::movement::MovementStatus::Failed => ReceiveCountMovementStatus::Failed,
        bark::movement::MovementStatus::Canceled => ReceiveCountMovementStatus::Canceled,
    }
}

/// Derives and stores the next Bark receive address.
#[wasm_bindgen]
pub async fn bark_reveal_next_address() -> Result<BarkRevealedReceiveAddress, JsValue> {
    let wallet = take_active_wallet().map_err(|err| JsValue::from_str(&err))?;
    let operation_result = async {
        let (address, index) = wallet.new_address_with_index().await.map_err(bark_error)?;
        Ok(BarkRevealedReceiveAddress {
            address: address.to_string(),
            index,
        })
    }
    .await;
    finish_wallet_operation(wallet, operation_result).map_err(|err| JsValue::from_str(&err))
}

/// Last stored VTXO key index, or `null` when Bark has not stored one.
/// `peek_next_keypair` does not store a key. The next index is `0` when none exist.
#[wasm_bindgen]
pub async fn bark_last_revealed_key_index() -> Result<JsValue, JsValue> {
    let wallet = take_active_wallet().map_err(|err| JsValue::from_str(&err))?;
    let operation_result = async {
        let (_keypair, next_index) = wallet.peek_next_keypair().await.map_err(bark_error)?;
        if next_index == 0 {
            Ok(None)
        } else {
            Ok(Some(next_index - 1))
        }
    }
    .await;
    match finish_wallet_operation(wallet, operation_result) {
        Ok(Some(index)) => Ok(JsValue::from(index)),
        Ok(None) => Ok(JsValue::NULL),
        Err(err) => Err(JsValue::from_str(&err)),
    }
}

/// Syncs with the Bark server, scans exit outputs, and returns the refresh status.
/// Skips the server while an emergency exit holds a pending round input.
/// A swept coin is marked spent before refresh, and that mark stays out of the
/// saved wallet until the seizure notice is stored.
#[wasm_bindgen]
pub async fn bark_sync() -> Result<String, JsValue> {
    let wallet = take_active_wallet().map_err(|err| JsValue::from_str(&err))?;
    let operation_result = sync_open_wallet(&wallet).await;
    match finish_wallet_operation(wallet, operation_result) {
        Ok(refresh_status) => {
            mark_session_synced();
            Ok(refresh_status)
        }
        Err(err) => {
            revert_swept_marks_on_stored_wallet().await;
            Err(JsValue::from_str(&err))
        }
    }
}

/// Drops the flush hold after the seizure notice is stored.
/// The following envelope export then saves the spent marks.
#[wasm_bindgen]
pub fn bark_commit_swept_vtxo_marks() {
    crate::swept_vtxo_mark_hold::release();
}

/// Puts swept coins back when the seizure notice was not stored.
#[wasm_bindgen]
pub async fn bark_revert_swept_vtxo_marks() -> Result<(), JsValue> {
    if !crate::swept_vtxo_mark_hold::is_held() {
        return Ok(());
    }
    let wallet = take_active_wallet().map_err(|err| JsValue::from_str(&err))?;
    let operation_result = revert_held_swept_vtxo_marks(&wallet).await;
    finish_wallet_operation(wallet, operation_result).map_err(|err| JsValue::from_str(&err))
}

async fn sync_open_wallet(wallet: &bark::Wallet) -> Result<String, String> {
    crate::emergency_exit::lock_spendable_exit_vtxos(wallet).await?;
    crate::emergency_exit::release_unsigned_spends_of_exit_vtxos(wallet).await?;
    sync_bark_server_unless_exit_holds_a_round(wallet).await?;
    let previous = crate::exit_seizure::record_exit_chain_notices(wallet).await;
    if !previous.is_empty() {
        begin_swept_vtxo_mark_hold(previous.clone())?;
        if let Err(err) = crate::exit_seizure::mark_swept_vtxos(wallet, &previous).await {
            let _ = revert_held_swept_vtxo_marks(wallet).await;
            return Err(err);
        }
    }
    let continued = sync_after_exit_chain_scan(wallet).await;
    if continued.is_err() {
        let _ = revert_held_swept_vtxo_marks(wallet).await;
    }
    continued
}

async fn sync_after_exit_chain_scan(wallet: &bark::Wallet) -> Result<String, String> {
    crate::emergency_exit::lock_spendable_exit_vtxos(wallet).await?;
    let refresh_status = delegated_refresh_status(wallet).await;
    sync_open_exits(wallet).await;
    Ok(refresh_status)
}

fn begin_swept_vtxo_mark_hold(
    previous: Vec<crate::exit_seizure::SweptVtxoPreviousState>,
) -> Result<(), String> {
    if previous.is_empty() {
        return Ok(());
    }
    if crate::swept_vtxo_mark_hold::is_held() {
        crate::swept_vtxo_mark_hold::add_previous(previous);
        return Ok(());
    }
    let deferral = hold_envelope_for_swept_marks_on_open_store()?;
    crate::swept_vtxo_mark_hold::begin(deferral, previous);
    Ok(())
}

fn hold_envelope_for_swept_marks_on_open_store()
-> Result<crate::envelope_export_hold::EnvelopeExportHold, String> {
    ACTIVE_RECORD_STORE.with(|slot| {
        let current = slot
            .try_borrow()
            .map_err(|_| "Bark record store is already borrowed".to_owned())?;
        let store = current
            .as_ref()
            .ok_or_else(|| "Bark session is not open".to_owned())?;
        store.hold_envelope_export()
    })
}

async fn revert_held_swept_vtxo_marks(wallet: &bark::Wallet) -> Result<(), String> {
    let previous = crate::swept_vtxo_mark_hold::take_previous();
    if previous.is_empty() {
        crate::swept_vtxo_mark_hold::release();
        return Ok(());
    }
    match restore_swept_vtxo_states(wallet, &previous).await {
        Ok(()) => {
            crate::swept_vtxo_mark_hold::release();
            Ok(())
        }
        Err(err) => {
            crate::swept_vtxo_mark_hold::put_previous_back(previous);
            Err(err)
        }
    }
}

async fn restore_swept_vtxo_states(
    wallet: &bark::Wallet,
    previous: &[crate::exit_seizure::SweptVtxoPreviousState],
) -> Result<(), String> {
    let current = wallet.all_vtxos().await.map_err(bark_error)?;
    for coin in previous {
        let Some(vtxo) = current.iter().find(|vtxo| vtxo.id() == coin.vtxo_id) else {
            continue;
        };
        if vtxo.state.kind() != bark::vtxo::VtxoStateKind::Spent {
            continue;
        }
        wallet
            .set_vtxo_states(
                [coin.vtxo_id],
                &coin.state,
                &[bark::vtxo::VtxoStateKind::Spent],
            )
            .await
            .map_err(bark_error)?;
    }
    Ok(())
}

async fn revert_swept_marks_on_stored_wallet() {
    if !crate::swept_vtxo_mark_hold::is_held() {
        return;
    }
    let Ok(wallet) = take_active_wallet() else {
        return;
    };
    let operation_result = revert_held_swept_vtxo_marks(&wallet).await;
    let _ = finish_wallet_operation(wallet, operation_result);
}

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = console, js_name = warn)]
    fn console_warn(s: &str);
}

/// Does not contact the server while an emergency exit holds a pending round input.
/// A round sync would forfeit that coin.
async fn sync_bark_server_unless_exit_holds_a_round(wallet: &bark::Wallet) -> Result<(), String> {
    if crate::emergency_exit::pending_round_includes_exit_held_input(wallet).await? {
        console_warn(
            "Bark skipped the server sync because an emergency exit holds a pending round input",
        );
        return Ok(());
    }
    sync_bark_server(wallet).await
}

/// Heartbeat, then `Wallet::sync`, then mailbox, Arkoor, rounds, and boards.
/// The first of those four errors fails the call. `Wallet::sync` only logs them.
async fn sync_bark_server(wallet: &bark::Wallet) -> Result<(), String> {
    wallet.refresh_server().await.map_err(bark_error)?;
    // Drive before `Wallet::sync` so this call sees a rejection. Sync drives
    // the same checkpoint again and only logs the failure.
    crate::pending_actions::continue_pending_offboards(wallet).await;
    wallet.sync().await;
    crate::pending_actions::continue_pending_offboards(wallet).await;
    crate::required_sync::require_mailbox_arkoor_rounds_and_boards(
        async { wallet.sync_mailbox().await.map_err(bark_error) },
        async { wallet.sync_pending_arkoor_sends().await.map_err(bark_error) },
        async {
            wallet
                .sync_pending_rounds()
                .await
                .map(|_| ())
                .map_err(bark_error)
        },
        async { wallet.sync_pending_boards().await.map_err(bark_error) },
    )
    .await
}

/// Chain progress of live exits. A failure leaves the refresh status in place.
async fn sync_open_exits(wallet: &bark::Wallet) {
    let _exit_sync = wallet.sync_exits().await;
}

/// `Wallet::sync` already resumes a stored delegated round. Submit another
/// only when that list is empty. Selector misses and schedule errors stay
/// inside this status so the caller can still treat the sync as successful.
///
/// An idle maintenance refresh then consolidates spendable dust, when some
/// set can pay for one output. A pending round, a stored refresh, or a warning
/// keeps its status and does not open a second round. An exit block keeps the
/// exit warning and still consolidates spendable dust.
async fn delegated_refresh_status(wallet: &bark::Wallet) -> String {
    let pending_round_count = match wallet.pending_round_states().await {
        Ok(states) => states.len(),
        Err(err) => {
            console_warn(&format!(
                "Bark could not read pending round states: {err:#}"
            ));
            return BARK_REFRESH_WARNING.to_owned();
        }
    };
    if !should_schedule_delegated_refresh(pending_round_count) {
        let exit_blocks_refresh = exit_locked_vtxo_blocks_refresh(wallet).await;
        return refresh_status_for_pending_round(exit_blocks_refresh).to_owned();
    }
    let maintenance_status = maintenance_refresh_status(wallet).await;
    if maintenance_status == BARK_REFRESH_EXIT_BLOCKED {
        schedule_dust_consolidation(wallet).await;
        return BARK_REFRESH_EXIT_BLOCKED.to_owned();
    }
    if !should_schedule_dust_consolidation(&maintenance_status) {
        return maintenance_status;
    }
    schedule_dust_consolidation(wallet).await
}

async fn maintenance_refresh_status(wallet: &bark::Wallet) -> String {
    match wallet.maybe_schedule_maintenance_refresh_delegated().await {
        Ok(scheduled) => {
            let status = refresh_status_after_schedule(scheduled.is_some());
            if status == BARK_REFRESH_IDLE && exit_locked_vtxo_blocks_refresh(wallet).await {
                BARK_REFRESH_EXIT_BLOCKED.to_owned()
            } else {
                status.to_owned()
            }
        }
        Err(err) => {
            console_warn(&format!(
                "Bark could not schedule maintenance refresh: {err:#}"
            ));
            BARK_REFRESH_WARNING.to_owned()
        }
    }
}

/// One delegated refresh of spendable coins below the VTXO dust limit.
/// A set that cannot pay stays idle. A coin the server rejects is left out
/// and the rest are submitted, so one rejection does not warn on every later sync.
async fn schedule_dust_consolidation(wallet: &bark::Wallet) -> String {
    let dust_vtxos = match spendable_dust_vtxos(wallet).await {
        Ok(vtxos) => vtxos,
        Err(err) => {
            console_warn(&format!(
                "Bark could not read spendable VTXOs for dust consolidation: {err:#}"
            ));
            return BARK_REFRESH_WARNING.to_owned();
        }
    };
    let mut excluded_vtxo_ids = HashSet::new();
    for _ in 0..DUST_CONSOLIDATION_REJECTION_ATTEMPTS {
        let candidates = dust_vtxos
            .iter()
            .filter(|vtxo| !excluded_vtxo_ids.contains(&vtxo.id()))
            .cloned()
            .collect::<Vec<_>>();
        let payable = match payable_spendable_dust(wallet, candidates).await {
            Ok(vtxos) => vtxos,
            Err(err) => {
                console_warn(&format!("Bark could not price dust consolidation: {err:#}"));
                return BARK_REFRESH_WARNING.to_owned();
            }
        };
        if payable.is_empty() {
            return BARK_REFRESH_IDLE.to_owned();
        }
        match wallet.refresh_vtxos_delegated(payable).await {
            Ok(round) => {
                return refresh_status_after_dust_consolidation(Ok(round.is_some())).to_owned();
            }
            Err(err) => {
                if finish_rejected_dust_attempt(&err, &mut excluded_vtxo_ids) {
                    continue;
                }
                let status = refresh_status_after_dust_consolidation(Err(&err));
                warn_about_dust_consolidation(&err, status);
                return status.to_owned();
            }
        }
    }
    console_warn(
        "Bark could not schedule dust consolidation after dropping coins the server rejected",
    );
    BARK_REFRESH_WARNING.to_owned()
}

/// `true` when this error named new inputs to leave out of the next submission.
/// A submission that names none is finished: the caller reports that error.
fn finish_rejected_dust_attempt(
    err: &anyhow::Error,
    excluded_vtxo_ids: &mut HashSet<bark::ark::VtxoId>,
) -> bool {
    let mut newly_excluded = 0;
    for vtxo_id in rejected_dust_vtxo_ids(err) {
        if excluded_vtxo_ids.insert(vtxo_id) {
            newly_excluded += 1;
        }
    }
    if newly_excluded == 0 {
        return false;
    }
    console_warn(&format!(
        "Bark left {newly_excluded} dust coin(s) out of consolidation after the server rejected them"
    ));
    true
}

fn rejected_dust_vtxo_ids(err: &anyhow::Error) -> Vec<bark::ark::VtxoId> {
    use server_rpc::StatusExt;
    for cause in err.chain() {
        if let Some(status) = cause.downcast_ref::<server_rpc::tonic::Status>() {
            return status.rejected_vtxos();
        }
    }
    Vec::new()
}

/// The subset that still covers the refresh fee and a non-dust output.
/// An empty result stays idle and does not submit a round, so no VTXO key is stored.
async fn payable_spendable_dust(
    wallet: &bark::Wallet,
    dust_vtxos: Vec<bark::WalletVtxo>,
) -> Result<Vec<bark::WalletVtxo>, anyhow::Error> {
    if !dust_total_meets_vtxo_dust(dust_vtxos.iter().map(|vtxo| vtxo.amount().to_sat())) {
        return Ok(Vec::new());
    }
    let ark_info = wallet.require_ark_info().await?;
    let tip_height = wallet.chain().tip().await?;
    let contributions = dust_vtxos
        .iter()
        .map(|vtxo| dust_coin_contribution(vtxo, &ark_info, tip_height))
        .collect::<Vec<_>>();
    let kept_indexes = payable_dust_indexes(
        &contributions,
        ark_info.fees.refresh.base_fee.to_sat(),
        bark::ark::vtxo::VTXO_DUST_SAT,
    );
    Ok(kept_indexes
        .into_iter()
        .map(|index| dust_vtxos[index].clone())
        .collect())
}

fn dust_coin_contribution(
    vtxo: &bark::WalletVtxo,
    ark_info: &bark::ark::ArkInfo,
    tip_height: bitcoin_ext::BlockHeight,
) -> (u64, u64) {
    let fee_info = bark::ark::fees::VtxoFeeInfo::from_vtxo_and_tip(vtxo.as_ref(), tip_height);
    let marginal_fee_sats = ark_info
        .fees
        .refresh
        .calculate_no_base_fee([fee_info])
        .map(|fee| fee.to_sat())
        .unwrap_or(u64::MAX);
    (vtxo.amount().to_sat(), marginal_fee_sats)
}

fn warn_about_dust_consolidation(err: &anyhow::Error, status: &str) {
    if status == BARK_REFRESH_IDLE {
        console_warn(&format!(
            "Bark left dust unconsolidated because the refresh fee would leave a sub-dust output: {err:#}"
        ));
        return;
    }
    console_warn(&format!(
        "Bark could not schedule dust consolidation: {err:#}"
    ));
}

async fn spendable_dust_vtxos(
    wallet: &bark::Wallet,
) -> Result<Vec<bark::WalletVtxo>, anyhow::Error> {
    let spendable_vtxos = wallet.spendable_vtxos().await?;
    let dust_limit = bark::ark::vtxo::VTXO_DUST;
    Ok(spendable_vtxos
        .into_iter()
        .filter(|vtxo| vtxo.amount() < dust_limit)
        .collect())
}

/// A coin locked by its emergency-exit movement is invisible to Bark's refresh
/// selector. When that coin is already inside the refresh window, say so instead
/// of reporting that nothing was due.
async fn exit_locked_vtxo_blocks_refresh(wallet: &bark::Wallet) -> bool {
    let Ok(tip_height) = wallet.chain().tip().await else {
        return false;
    };
    let refresh_expiry_threshold = wallet.config().vtxo_refresh_expiry_threshold;
    let exits = wallet.exit_mgr().get_exit_vtxos().await;
    for exit in exits {
        let Some(movement_id) = exit.movement_id() else {
            continue;
        };
        let Ok(vtxo) = wallet.get_vtxo_by_id(exit.id()).await else {
            continue;
        };
        let locked_by_this_exit = matches!(
            &vtxo.state,
            bark::vtxo::VtxoState::Locked {
                holder: Some(bark::vtxo::VtxoLockHolder::Movement { id }),
            } if *id == movement_id
        );
        if locked_by_this_exit
            && vtxo_is_inside_refresh_expiry_window(
                tip_height,
                vtxo.expiry_height(),
                refresh_expiry_threshold,
            )
        {
            return true;
        }
    }
    false
}

/// Seized exit outputs from the last completed scan, as JSON
/// `{"exitNodeSweepVtxoItems":[{"vtxoId":"...","nodeKind":"anchor"}]}`.
/// `nodeKind` is `anchor`, `internal`, `leaf`, or `checkpoint`. An empty array means that
/// scan found none. A scan that could not read the wallet, or could not read every watched
/// output, keeps the previous items.
#[wasm_bindgen]
pub fn bark_exit_chain_notices() -> String {
    crate::exit_seizure::exit_chain_notices_json()
}

/// Spent outputs for VTXO ids already stored on a notice. The JSON argument is a
/// string array of VTXO ids. The result uses the same shape as
/// `bark_exit_chain_notices`, including `spentTxid` and `spentVout`.
/// A VTXO that can no longer be read is omitted. A chain read that does not
/// cover every watched output fails this call and leaves the stored notice as it was.
#[wasm_bindgen]
pub async fn bark_backfill_exit_chain_notices(vtxo_ids_json: String) -> Result<String, JsValue> {
    run_with_open_wallet(async |wallet| {
        let vtxo_ids = serde_json::from_str::<Vec<String>>(&vtxo_ids_json)
            .map_err(|err| format!("Bark exit notice VTXO ids are invalid: {err}"))?;
        crate::exit_seizure::backfill_exit_chain_notices_json(wallet, &vtxo_ids).await
    })
    .await
}

/// Chain tip and the first block of the next refresh period, as JSON, or `null`.
/// `null` covers a wallet without spendable VTXOs and a chain or store read failure,
/// so a successful sync is not undone by this read.
#[wasm_bindgen]
pub async fn bark_next_refresh_schedule() -> Result<String, JsValue> {
    run_with_open_wallet(async |wallet| {
        let tip_height = read_or_warn("chain tip", wallet.chain().tip().await);
        let required_refresh_height = read_or_warn(
            "next required refresh height",
            wallet.get_next_required_refresh_blockheight().await,
        )
        .flatten();
        next_refresh_schedule_json(tip_height, required_refresh_height)
    })
    .await
}

fn read_or_warn<T>(label: &str, read: anyhow::Result<T>) -> Option<T> {
    match read {
        Ok(value) => Some(value),
        Err(err) => {
            console_warn(&format!("Bark could not read the {label}: {err:#}"));
            None
        }
    }
}

/// Spendable, locked, and exiting satoshis. Exiting sats are coins in an emergency exit
/// and are not part of the spendable or locked figures.
/// Refused until `bark_sync` has succeeded in this session.
#[wasm_bindgen]
pub async fn bark_balance() -> Result<String, JsValue> {
    require_session_synced().map_err(|err| JsValue::from_str(&err))?;
    let wallet = take_active_wallet().map_err(|err| JsValue::from_str(&err))?;
    let operation_result = crate::pending_actions::read_session_balance_json(&wallet).await;
    finish_wallet_operation(wallet, operation_result).map_err(|err| JsValue::from_str(&err))
}
