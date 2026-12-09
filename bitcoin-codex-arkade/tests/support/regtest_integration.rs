//! Shared helpers for native Arkade regtest integration tests (Docker + regtest.mjs + Esplora).

#![allow(dead_code)]

use std::path::PathBuf;
use std::process::Command;
use std::time::Duration;

use bip39::{Language, Mnemonic};
use bitcoin_codex_arkade::{ArkadeSession, NetworkMode, OpenArkadeSessionParams};
use serde::Deserialize;

pub const DEFAULT_ARKD_URL: &str = "http://localhost:7070";
pub const DEFAULT_ARKD_ADMIN_URL: &str = "http://localhost:7071";
pub const DEFAULT_ESPLORA_URL: &str = "http://localhost:7030/api";
pub const DEFAULT_ARKD_CONTAINER: &str = "bitcoin-codex-regtest-arkd";

pub const DEFAULT_BOARD_SATS: u64 = 200_000;
/// Self-send fraction used to split a boarded VTXO into two preconfirmed outputs (REG-07).
pub const PRECONFIRMED_SELF_SEND_FRACTION: f64 = 0.4;
/// Second-hop self-send fraction — below the first-hop payment so coin selection spends change
/// from the first split, leaving a sibling vtxo on the upstream ark host (REG-07 topology).
pub const PRECONFIRMED_CHAINED_SELF_SEND_FRACTION: f64 = 0.3;
/// Matches E2E `BOARDING_COOPERATIVE_SETTLE_BUDGET_MS`.
/// `.env.regtest` `ARKD_BOARDING_EXIT_DELAY=180` is a ~180s wall-clock window; settle must
/// finish 5s before that, measured from the confirmation block timestamp.
pub const BOARDING_COOPERATIVE_SETTLE_BUDGET: Duration = Duration::from_secs(175);
pub const BOARDING_ESPLORA_CONFIRM_TIMEOUT: Duration = Duration::from_secs(20);

pub struct RegtestEndpoints {
    pub arkd_url: String,
    pub arkd_admin_url: String,
    pub esplora_url: String,
    pub arkd_container: String,
}

/// Matches `scripts/arkade-regtest-health.mjs` (`ARKD_ADMIN_REGTEST_URL` + `/v1/admin/wallet/status`).
pub fn arkd_admin_wallet_status_url(arkd_admin_url: &str) -> String {
    format!(
        "{}/v1/admin/wallet/status",
        arkd_admin_url.trim_end_matches('/')
    )
}

pub fn regtest_enabled() -> bool {
    std::env::var("ARKADE_REGTEST_RUN")
        .map(|value| value == "1")
        .unwrap_or(false)
}

pub fn regtest_endpoints() -> RegtestEndpoints {
    RegtestEndpoints {
        arkd_url: std::env::var("ARKADE_REGTEST_ARKD_URL")
            .unwrap_or_else(|_| DEFAULT_ARKD_URL.to_string()),
        arkd_admin_url: std::env::var("ARKD_ADMIN_REGTEST_URL")
            .unwrap_or_else(|_| DEFAULT_ARKD_ADMIN_URL.to_string()),
        esplora_url: std::env::var("ARKADE_REGTEST_ESPLORA_URL")
            .unwrap_or_else(|_| DEFAULT_ESPLORA_URL.to_string()),
        arkd_container: std::env::var("ARKD_REGTEST_CONTAINER")
            .unwrap_or_else(|_| DEFAULT_ARKD_CONTAINER.to_string()),
    }
}

pub fn repo_root() -> PathBuf {
    if let Ok(root) = std::env::var("BITCOIN_CODEX_REPO_ROOT") {
        return PathBuf::from(root);
    }
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("repo root")
        .to_path_buf()
}

/// Default E2E export path (`ARKADE_REGTEST_EXPORT_BOARDED_FIXTURE=1` from `frontend/`).
pub const DEFAULT_BOARDED_FIXTURE_RELATIVE: &str =
    "frontend/test-results/arkade-boarded-fixture.json";

/// Resolve a fixture path from `ARKADE_REGTEST_BOARDED_FIXTURE`.
///
/// `cargo test -p bitcoin-codex-arkade` runs with cwd `bitcoin-codex-arkade/`, so repo-relative paths like
/// `frontend/test-results/arkade-boarded-fixture.json` must be anchored at the repo root.
pub fn resolve_regtest_fixture_path(path: &str) -> PathBuf {
    let path_buf = PathBuf::from(path);
    if path_buf.is_absolute() {
        return path_buf;
    }
    if let Ok(cwd) = std::env::current_dir() {
        let from_cwd = cwd.join(&path_buf);
        if from_cwd.is_file() {
            return from_cwd;
        }
    }
    repo_root().join(&path_buf)
}

pub fn run_regtest_cli(args: &[&str]) {
    let regtest_cli = repo_root().join("regtest/regtest.mjs");
    let output = Command::new("node")
        .arg(&regtest_cli)
        .args(args)
        .current_dir(repo_root())
        .output()
        .unwrap_or_else(|error| panic!("failed to spawn regtest CLI {args:?}: {error}"));
    if !output.status.success() {
        panic!(
            "regtest CLI {:?} failed: {}",
            args,
            String::from_utf8_lossy(&output.stderr)
        );
    }
}

/// `node regtest.mjs rpc …` stdout. `run_regtest_cli` drops it.
pub fn bitcoin_cli_stdout(args: &[&str]) -> String {
    let regtest_cli = repo_root().join("regtest/regtest.mjs");
    let mut rpc_args = vec!["rpc"];
    rpc_args.extend_from_slice(args);
    let output = Command::new("node")
        .arg(&regtest_cli)
        .args(&rpc_args)
        .current_dir(repo_root())
        .output()
        .unwrap_or_else(|error| panic!("failed to spawn bitcoin rpc {args:?}: {error}"));
    if !output.status.success() {
        panic!(
            "bitcoin rpc {:?} failed: {}",
            args,
            String::from_utf8_lossy(&output.stderr)
        );
    }
    String::from_utf8_lossy(&output.stdout).trim().to_string()
}

pub fn docker_command(args: &[&str]) {
    let output = Command::new("docker")
        .args(args)
        .output()
        .unwrap_or_else(|error| panic!("failed to run docker {args:?}: {error}"));
    if !output.status.success() {
        panic!(
            "docker {:?} failed: {}",
            args,
            String::from_utf8_lossy(&output.stderr)
        );
    }
}

pub fn docker_restart(container: &str) {
    docker_command(&["restart", container]);
}

pub fn docker_stop(container: &str) {
    docker_command(&["stop", container]);
}

pub fn docker_start(container: &str) {
    docker_command(&["start", container]);
}

pub fn fresh_test_mnemonic() -> String {
    let mut entropy = [0u8; 16];
    getrandom::getrandom(&mut entropy).expect("entropy");
    Mnemonic::from_entropy_in(Language::English, &entropy)
        .expect("mnemonic")
        .to_string()
}

pub fn fund_regtest_address(address: &str, sats: u64) {
    let btc = format!("{:.8}", sats as f64 / 100_000_000.0);
    run_regtest_cli(&["faucet", address, &btc, "--confirm"]);
}

pub fn mine_blocks(count: u32) {
    run_regtest_cli(&["mine", &count.to_string()]);
}

pub fn rotate_signer_with_future_cutoff() {
    let cutoff = format!("+{}", 7 * 86_400);
    run_regtest_cli(&["rotate-signer", "--cutoff", &cutoff]);
}

pub struct ArkPauseGuard {
    arkd_container: String,
}

impl ArkPauseGuard {
    pub fn pause_arkd_operator(endpoints: &RegtestEndpoints) -> Self {
        docker_stop(&endpoints.arkd_container);
        Self {
            arkd_container: endpoints.arkd_container.clone(),
        }
    }
}

impl Drop for ArkPauseGuard {
    fn drop(&mut self) {
        docker_start(&self.arkd_container);
        std::thread::sleep(Duration::from_secs(8));
    }
}

#[derive(Debug, Deserialize)]
struct EsploraUtxo {
    value: u64,
    status: EsploraUtxoStatus,
}

#[derive(Debug, Deserialize)]
struct EsploraUtxoStatus {
    confirmed: bool,
    #[serde(default)]
    block_time: Option<u64>,
}

fn unix_now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .expect("system clock before UNIX epoch")
        .as_secs()
}

async fn http_get_ok(url: &str) -> bool {
    reqwest::Client::new()
        .get(url)
        .send()
        .await
        .map(|response| response.status().is_success())
        .unwrap_or(false)
}

pub async fn wait_for_regtest_healthy(endpoints: &RegtestEndpoints) {
    let esplora_tip_url = format!(
        "{}/blocks/tip/height",
        endpoints.esplora_url.trim_end_matches('/')
    );
    let arkd_info_url = format!("{}/v1/info", endpoints.arkd_url.trim_end_matches('/'));
    let arkd_wallet_status_url = arkd_admin_wallet_status_url(&endpoints.arkd_admin_url);

    for _ in 0..90 {
        let esplora_ok = http_get_ok(&esplora_tip_url).await;
        let arkd_ok = http_get_ok(&arkd_info_url).await;
        let wallet_synced = http_get_ok(&arkd_wallet_status_url).await;
        if esplora_ok && arkd_ok && wallet_synced {
            return;
        }
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
    panic!(
        "arkade-regtest stack did not become healthy in time (arkd admin wallet status: {arkd_wallet_status_url})"
    );
}

pub async fn restart_arkd_operator(endpoints: &RegtestEndpoints) {
    docker_restart(&endpoints.arkd_container);
    wait_for_regtest_healthy(endpoints).await;
}

/// Waits until Esplora shows `min_sats` confirmed at `address`.
/// Returns the newest confirmation `block_time` (unix seconds). The cooperative
/// boarding window starts at that timestamp.
pub async fn wait_for_confirmed_esplora_sats(
    esplora_url: &str,
    address: &str,
    min_sats: u64,
) -> u64 {
    let client = reqwest::Client::new();
    let base = esplora_url.trim_end_matches('/');
    let deadline = std::time::Instant::now() + BOARDING_ESPLORA_CONFIRM_TIMEOUT;
    while std::time::Instant::now() < deadline {
        let url = format!("{base}/address/{address}/utxo");
        if let Ok(response) = client.get(&url).send().await
            && response.status().is_success()
            && let Ok(utxos) = response.json::<Vec<EsploraUtxo>>().await
        {
            let confirmed: Vec<_> = utxos.iter().filter(|utxo| utxo.status.confirmed).collect();
            let confirmed_total = confirmed.iter().map(|utxo| utxo.value).sum::<u64>();
            if confirmed_total >= min_sats {
                return confirmed
                    .iter()
                    .filter_map(|utxo| utxo.status.block_time)
                    .max()
                    .unwrap_or_else(|| {
                        panic!("confirmed UTXO at {address} has no Esplora block_time")
                    });
            }
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
    panic!("timeout waiting for confirmed UTXOs at {address}");
}

pub async fn open_session(
    endpoints: &RegtestEndpoints,
    mnemonic: &str,
    persistence_json: Option<&str>,
) -> ArkadeSession {
    ArkadeSession::open(OpenArkadeSessionParams {
        mnemonic_words: mnemonic,
        network_mode: NetworkMode::Regtest,
        arkade_server_url: endpoints.arkd_url.clone(),
        delegator_url: String::new(),
        esplora_url: endpoints.esplora_url.clone(),
        sdk_persistence_json: persistence_json,
        bumper_changeset_json: None,
        bumper_full_scan_done: false,
    })
    .await
    .expect("open session")
    .0
}

fn boarding_settle_error_must_not_retry(error_message: &str) -> bool {
    // `settle_vtxos` / `join_next_batch` registers an intent before the round completes.
    // Retrying after a mid-round client or operator failure re-registers inputs and wedges arkd
    // (`duplicated input`, `not a wallet script`, `not enough intent confirmations`).
    // An output that has left the cooperative window never becomes settleable again.
    error_message.contains("Failed to join batch")
        || error_message.contains("batch failed")
        || error_message.contains("cooperative settle window")
        || error_message.contains("spent unilaterally")
}

pub async fn board_wallet_to_arkade(
    session: &ArkadeSession,
    confirmation_blocktime_secs: u64,
    board_sats: u64,
) {
    let cooperative_deadline_secs =
        confirmation_blocktime_secs + BOARDING_COOPERATIVE_SETTLE_BUDGET.as_secs();
    let mut last_error = String::from("boarding settle never attempted");

    while unix_now_secs() < cooperative_deadline_secs {
        session
            .sync_with_operator()
            .await
            .expect("sync during boarding settle");
        let status = session.boarding_status().await.expect("boarding status");
        if status.expired_sats > 0 && status.spendable_sats < board_sats.saturating_sub(10_000) {
            panic!(
                "Boarding UTXO left cooperative settle window: expired {} sats \
                 (confirmation block time {confirmation_blocktime_secs})",
                status.expired_sats
            );
        }
        if status.spendable_sats < board_sats.saturating_sub(10_000) {
            tokio::time::sleep(Duration::from_millis(300)).await;
            continue;
        }

        match session.onboard_boarded_utxos().await {
            Ok(result) if result.status == "completed" => return,
            Ok(result) if result.status == "waiting_for_operator" => {
                last_error = "waiting for operator batch".to_string();
                let status = session.boarding_status().await.expect("boarding status");
                if status.expired_sats > 0
                    && status.spendable_sats < board_sats.saturating_sub(10_000)
                {
                    panic!(
                        "Boarding UTXO left cooperative settle window: expired {} sats \
                         (confirmation block time {confirmation_blocktime_secs})",
                        status.expired_sats
                    );
                }
                if status.spendable_sats < board_sats.saturating_sub(10_000) {
                    return;
                }
            }
            Ok(result) => last_error = format!("onboard returned {}", result.status),
            Err(error) => {
                let error_message = error.to_string();
                if boarding_settle_error_must_not_retry(&error_message) {
                    panic!(
                        "boarding cooperative settle failed with non-retryable batch error: \
                         {error_message}. Do not retry `join_next_batch` after this — run \
                         `ARKD_VTXO_TREE_EXPIRY=200 npm run regtest:clean-start` from frontend/ \
                         and rerun with --test-threads=1"
                    );
                }
                last_error = error_message;
            }
        }
        eprintln!("onboard retry ({last_error})");
        tokio::time::sleep(Duration::from_millis(800)).await;
    }

    panic!(
        "boarding cooperative settle failed before deadline: {last_error}. \
         Try a clean regtest stack (`npm run regtest:clean-start` from frontend/) and rerun with --test-threads=1"
    );
}

pub async fn fund_and_board_wallet(
    endpoints: &RegtestEndpoints,
    session: &ArkadeSession,
    board_sats: u64,
) {
    let boarding_address = session.boarding_address().expect("boarding address");
    fund_regtest_address(&boarding_address, board_sats);
    let confirmation_blocktime_secs =
        wait_for_confirmed_esplora_sats(&endpoints.esplora_url, &boarding_address, board_sats)
            .await;
    board_wallet_to_arkade(session, confirmation_blocktime_secs, board_sats).await;
}

/// Open a fresh wallet, fund the boarding address, and cooperatively settle on the **current**
/// regtest stack.
///
/// Restarts `arkd` first (same isolation as serial E2E `@arkade-regtest` `beforeEach`). Call after
/// a clean stack boot (`ARKD_VTXO_TREE_EXPIRY=200 npm run regtest:clean-start` from `frontend/`
/// for boarding-heavy flows).
pub async fn prepare_boarded_session(
    endpoints: &RegtestEndpoints,
    board_sats: u64,
) -> (ArkadeSession, String) {
    restart_arkd_operator(endpoints).await;
    wait_for_regtest_healthy(endpoints).await;

    let mnemonic = fresh_test_mnemonic();
    let session = open_session(endpoints, &mnemonic, None).await;
    session
        .sync_with_operator()
        .await
        .expect("initial operator sync");

    fund_and_board_wallet(endpoints, &session, board_sats).await;

    mine_blocks(1);
    session.sync_with_operator().await.expect("post-board sync");
    let balance_after_board = session.balance().await.expect("balance after board");
    assert!(
        balance_after_board.offchain_spendable_sats > 0 || balance_after_board.confirmed_sats > 0,
        "expected Arkade balance after boarding"
    );

    (session, mnemonic)
}

#[derive(Debug, Deserialize)]
pub struct BoardedWalletFixture {
    pub mnemonic: String,
    pub persistence_before_rotate: String,
}

/// Loads `{ mnemonic, persistence_before_rotate }` from `ARKADE_REGTEST_BOARDED_FIXTURE` or the
/// default E2E export path when that file exists.
pub fn load_boarded_fixture() -> Option<BoardedWalletFixture> {
    let path = std::env::var("ARKADE_REGTEST_BOARDED_FIXTURE")
        .unwrap_or_else(|_| DEFAULT_BOARDED_FIXTURE_RELATIVE.to_string());
    let resolved = resolve_regtest_fixture_path(&path);
    if !resolved.is_file() {
        return None;
    }
    let json = std::fs::read_to_string(&resolved).expect("read boarded wallet fixture");
    serde_json::from_str(&json).ok()
}

/// Opens a boarded wallet from an E2E-exported fixture when available; otherwise funds and boards
/// natively (requires a clean regtest stack — see `prepare_boarded_session`).
pub async fn open_boarded_session_or_fixture(
    endpoints: &RegtestEndpoints,
    board_sats: u64,
) -> ArkadeSession {
    if let Some(fixture) = load_boarded_fixture() {
        eprintln!(
            "open_boarded_session_or_fixture: using boarded fixture at {:?}",
            std::env::var("ARKADE_REGTEST_BOARDED_FIXTURE")
                .map(PathBuf::from)
                .unwrap_or_else(|_| repo_root().join(DEFAULT_BOARDED_FIXTURE_RELATIVE))
        );
        restart_arkd_operator(endpoints).await;
        wait_for_regtest_healthy(endpoints).await;
        let session = open_session(
            endpoints,
            &fixture.mnemonic,
            Some(&fixture.persistence_before_rotate),
        )
        .await;
        session
            .sync_with_operator()
            .await
            .expect("sync after boarded fixture open");
        let balance = session.balance().await.expect("balance after fixture open");
        assert!(
            balance.offchain_spendable_sats > 0 || balance.confirmed_sats > 0,
            "boarded fixture wallet has no spendable balance"
        );
        return session;
    }

    prepare_boarded_session(endpoints, board_sats).await.0
}

pub async fn send_arkade_self_payment(
    session: &ArkadeSession,
    amount_sats: u64,
    use_fresh_receive_address: bool,
) {
    use bitcoin_codex_arkade::SendPaymentParams;

    let address = if use_fresh_receive_address {
        session
            .reveal_next_offchain_address()
            .expect("reveal offchain receive address")
    } else {
        session
            .peek_offchain_address()
            .expect("peek offchain receive address")
    };
    session
        .send_payment(SendPaymentParams {
            address,
            amount_sats,
        })
        .await
        .expect("arkade self-send payment");
    session
        .sync_with_operator()
        .await
        .expect("sync after arkade self-send");
}

/// Boarded wallet with preconfirmed VTXOs after two chained self-sends (E2E REG-07 topology).
pub async fn prepare_chained_preconfirmed_session(
    endpoints: &RegtestEndpoints,
    board_sats: u64,
) -> ArkadeSession {
    let (session, _) = prepare_boarded_session(endpoints, board_sats).await;
    let first_self_send_sats = (board_sats as f64 * PRECONFIRMED_SELF_SEND_FRACTION) as u64;
    send_arkade_self_payment(&session, first_self_send_sats, false).await;
    let second_self_send_sats =
        (board_sats as f64 * PRECONFIRMED_CHAINED_SELF_SEND_FRACTION) as u64;
    send_arkade_self_payment(&session, second_self_send_sats, true).await;
    session
}

pub async fn fund_bumper_wallet(
    session: &ArkadeSession,
    endpoints: &RegtestEndpoints,
    bumper_sats: u64,
) {
    let bumper = session.onchain_bumper_info().await.expect("bumper info");
    fund_regtest_address(&bumper.address, bumper_sats);
    wait_for_confirmed_esplora_sats(&endpoints.esplora_url, &bumper.address, bumper_sats).await;

    let bumper_deadline = std::time::Instant::now() + Duration::from_secs(30);
    while std::time::Instant::now() < bumper_deadline {
        let refreshed = session.onchain_bumper_info().await.expect("bumper re-sync");
        if refreshed.balance_sats >= bumper_sats.saturating_sub(1_000) {
            return;
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
    }
    let refreshed = session
        .onchain_bumper_info()
        .await
        .expect("bumper balance check");
    assert!(
        refreshed.balance_sats >= bumper_sats.saturating_sub(1_000),
        "bumper wallet not funded: {} sats (expected at least {})",
        refreshed.balance_sats,
        bumper_sats.saturating_sub(1_000)
    );
}

pub async fn esplora_http_status(esplora_url: &str, path: &str) -> u16 {
    let url = format!(
        "{}/{}",
        esplora_url.trim_end_matches('/'),
        path.trim_start_matches('/')
    );
    reqwest::Client::new()
        .get(&url)
        .send()
        .await
        .map(|response| response.status().as_u16())
        .unwrap_or(0)
}

pub async fn esplora_tx_endpoint_status(esplora_url: &str, txid: &str, suffix: &str) -> u16 {
    esplora_http_status(esplora_url, &format!("tx/{txid}{suffix}")).await
}

pub async fn wait_for_esplora_tx_raw(esplora_url: &str, txid: &str, timeout: Duration) -> bool {
    let deadline = std::time::Instant::now() + timeout;
    while std::time::Instant::now() < deadline {
        if esplora_tx_endpoint_status(esplora_url, txid, "/raw").await == 200 {
            return true;
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
    }
    false
}
