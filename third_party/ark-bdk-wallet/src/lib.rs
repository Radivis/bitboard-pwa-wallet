use anyhow::Result;
use ark_client::error::Error;
use ark_client::error::ErrorContext;
use ark_client::wallet::Balance;
use ark_client::wallet::OnchainWallet;
use ark_core::SelectedUtxo;
use ark_core::UtxoCoinSelection;
use bdk_esplora::EsploraAsyncExt;
use bdk_wallet::chain::Merge;
use bdk_wallet::ChangeSet;
use bdk_wallet::KeychainKind;
use bdk_wallet::SignOptions;
use bdk_wallet::TxOrdering;
use bdk_wallet::Wallet as BdkWallet;
use bitcoin::bip32::Xpriv;
use bitcoin::key::Keypair;
use bitcoin::key::Secp256k1;
use bitcoin::secp256k1::All;
use bitcoin::Address;
use bitcoin::Amount;
use bitcoin::FeeRate;
use bitcoin::Network;
use bitcoin::Psbt;
use jiff::Timestamp;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::sync::RwLock;

pub struct Wallet<DB> {
    // Retained so `new` / `new_from_xpriv` keep the same inputs. BDK holds the signing key.
    #[allow(dead_code)]
    kp: Keypair,
    #[allow(dead_code)]
    secp: Secp256k1<All>,
    inner: Arc<RwLock<BdkWallet>>,
    client: esplora_client::AsyncClient,
    #[allow(dead_code)]
    db: DB,
    completed_full_scan: AtomicBool,
    accumulated_changeset: RwLock<ChangeSet>,
    bumper_hydrate_fell_back_to_empty: bool,
}

impl<DB> Wallet<DB> {
    pub fn new(
        kp: Keypair,
        secp: Secp256k1<All>,
        network: Network,
        esplora_url: &str,
        db: DB,
    ) -> Result<Self> {
        let key = kp.secret_key();
        let xprv = Xpriv::new_master(network, key.as_ref())?;
        Self::new_from_xpriv(xprv, secp, network, esplora_url, db)
    }

    /// Create a new wallet from a BIP32 extended private key.
    ///
    /// This avoids the double-derivation that occurs when using [`Self::new`] with a keypair
    /// derived from an existing Xpriv. Use this when you already have an Xpriv (e.g. from a
    /// BIP39 mnemonic).
    pub fn new_from_xpriv(
        xprv: Xpriv,
        secp: Secp256k1<All>,
        network: Network,
        esplora_url: &str,
        db: DB,
    ) -> Result<Self> {
        Self::new_from_xpriv_hydrated(xprv, secp, network, esplora_url, db, None, false)
    }

    /// Create or hydrate a BIP84 bumper wallet from a persisted SegWit-0 changeset.
    pub fn new_from_xpriv_hydrated(
        xprv: Xpriv,
        secp: Secp256k1<All>,
        network: Network,
        esplora_url: &str,
        db: DB,
        changeset_json: Option<&str>,
        full_scan_done: bool,
    ) -> Result<Self> {
        let kp = xprv.to_keypair(&secp);
        let (mut wallet, used_empty) = create_or_load_bip84_wallet(xprv, network, changeset_json)?;
        let bumper_hydrate_fell_back_to_empty =
            bumper_changeset_hydrate_fell_back_to_empty(changeset_json, used_empty);
        let accumulated = if used_empty {
            wallet.take_staged().unwrap_or_default()
        } else {
            changeset_json
                .and_then(|json| serde_json::from_str(json).ok())
                .unwrap_or_else(|| wallet.take_staged().unwrap_or_default())
        };

        let client = esplora_client::Builder::new(esplora_url)
            .timeout(BUMPER_ESPLORA_HTTP_TIMEOUT_SECS)
            .build_async()?;

        Ok(Self {
            kp,
            secp,
            inner: Arc::new(RwLock::new(wallet)),
            client,
            db,
            completed_full_scan: AtomicBool::new(completed_full_scan_from_hydrate(
                full_scan_done,
                used_empty,
            )),
            accumulated_changeset: RwLock::new(accumulated),
            bumper_hydrate_fell_back_to_empty,
        })
    }

    /// True when a persisted changeset was supplied and hydrate created an empty wallet instead.
    pub fn bumper_hydrate_fell_back_to_empty(&self) -> bool {
        self.bumper_hydrate_fell_back_to_empty
    }

    pub fn export_changeset_json(&self) -> Result<String, Error> {
        let mut wallet = self
            .inner
            .write()
            .map_err(|e| Error::consumer(format!("failed to get write lock: {e}")))?;
        let mut accumulated = self
            .accumulated_changeset
            .write()
            .map_err(|e| Error::consumer(format!("failed to get changeset write lock: {e}")))?;
        if let Some(staged) = wallet.take_staged() {
            accumulated.merge(staged);
        }
        serde_json::to_string(&*accumulated)
            .map_err(|e| Error::wallet(format!("serialize bumper changeset: {e}")))
    }

    pub fn completed_full_scan(&self) -> bool {
        self.completed_full_scan.load(Ordering::Acquire)
    }

    /// Script hex of unspent outputs already in this wallet. Does not scan Esplora.
    pub fn unspent_script_hexes(&self) -> Result<Vec<String>, Error> {
        use bitcoin::hex::DisplayHex;
        let wallet = self
            .inner
            .read()
            .map_err(|e| Error::consumer(format!("failed to get read lock: {e}")))?;
        Ok(wallet
            .list_unspent()
            .map(|utxo| utxo.txout.script_pubkey.as_bytes().to_lower_hex_string())
            .collect())
    }

    fn scan_unix_secs() -> Result<u64, Error> {
        let now: std::time::Duration = Timestamp::now()
            .as_duration()
            .try_into()
            .map_err(Error::wallet)?;
        Ok(now.as_secs())
    }

    /// Esplora-sync unused revealed scripts (displayed tip + unused change) and apply into BDK.
    pub async fn sync_unused_spks(&self) -> Result<(), Error> {
        let now_secs = Self::scan_unix_secs()?;
        let update = self.unused_spk_esplora_update(now_secs).await?;
        self.inner
            .write()
            .map_err(|e| Error::consumer(format!("failed to get write lock: {e}")))?
            .apply_update(update)
            .map_err(Error::wallet)?;
        Ok(())
    }

    async fn unused_spk_esplora_update(&self, now_secs: u64) -> Result<bdk_wallet::Update, Error> {
        let request = {
            let wallet = self
                .inner
                .read()
                .map_err(|e| Error::consumer(format!("failed to get read lock: {e}")))?;
            unused_spk_sync_request(&wallet, now_secs)
        };
        self.client
            .sync(request, BUMPER_ESPLORA_PARALLEL_REQUESTS)
            .await
            .map_err(Error::wallet)
            .context("Failed syncing unused bumper scripts")
            .map(Into::into)
    }

    /// Refresh scripts that can still fund a CPFP: current unspent outputs and unused change.
    /// Does not walk every historically revealed bumper script.
    pub async fn sync_spendable_scripts(&self) -> Result<(), Error> {
        let now_secs = Self::scan_unix_secs()?;
        let update = self.spendable_spk_esplora_update(now_secs).await?;
        self.inner
            .write()
            .map_err(|e| Error::consumer(format!("failed to get write lock: {e}")))?
            .apply_update(update)
            .map_err(Error::wallet)?;
        Ok(())
    }

    async fn spendable_spk_esplora_update(
        &self,
        now_secs: u64,
    ) -> Result<bdk_wallet::Update, Error> {
        let request = {
            let wallet = self
                .inner
                .read()
                .map_err(|e| Error::consumer(format!("failed to get read lock: {e}")))?;
            spendable_spk_sync_request(&wallet, now_secs)
        };
        self.client
            .sync(request, BUMPER_FULL_SCAN_PARALLEL_REQUESTS)
            .await
            .map_err(Error::wallet)
            .context("Failed syncing wallet")
            .map(Into::into)
    }

    async fn incremental_esplora_update(&self, now_secs: u64) -> Result<bdk_wallet::Update, Error> {
        // Drop the wallet lock before awaiting Esplora. A guard kept alive across the
        // await deadlocks the single-threaded WASM worker when another call needs the
        // lock (address peek, apply_update, changeset export).
        let request = {
            let wallet = self
                .inner
                .read()
                .map_err(|e| Error::consumer(format!("failed to get read lock: {e}")))?;
            wallet.start_sync_with_revealed_spks_at(now_secs)
        };
        self.client
            .sync(request, BUMPER_ESPLORA_PARALLEL_REQUESTS)
            .await
            .map_err(Error::wallet)
            .context("Failed syncing wallet")
            .map(Into::into)
    }

    async fn full_esplora_update(&self, now_secs: u64) -> Result<bdk_wallet::Update, Error> {
        let request = {
            let wallet = self
                .inner
                .read()
                .map_err(|e| Error::consumer(format!("failed to get read lock: {e}")))?;
            wallet.start_full_scan_at(now_secs)
        };
        self.client
            .full_scan(
                request,
                BUMPER_FULL_SCAN_STOP_GAP,
                BUMPER_FULL_SCAN_PARALLEL_REQUESTS,
            )
            .await
            .map_err(Error::wallet)
            .context("Failed syncing wallet")
            .map(Into::into)
    }

    async fn fetch_esplora_update(&self) -> Result<(bdk_wallet::Update, bool), Error> {
        let now_secs = Self::scan_unix_secs()?;
        match bumper_wallet_scan_kind(self.completed_full_scan.load(Ordering::Acquire)) {
            BumperWalletScanKind::Incremental => {
                Ok((self.incremental_esplora_update(now_secs).await?, false))
            }
            BumperWalletScanKind::Full => Ok((self.full_esplora_update(now_secs).await?, true)),
        }
    }
}

impl<DB> OnchainWallet for Wallet<DB>
where
    DB: Send + Sync,
{
    fn get_onchain_address(&self) -> Result<Address, Error> {
        let info = self
            .inner
            .write()
            .map_err(|e| Error::consumer(format!("failed to get write lock: {e}")))?
            .next_unused_address(KeychainKind::External);

        Ok(info.address)
    }

    async fn sync(&self) -> Result<(), Error> {
        let (update, mark_full_scan_done) = self.fetch_esplora_update().await?;
        self.inner
            .write()
            .map_err(|e| Error::consumer(format!("failed to get write lock: {e}")))?
            .apply_update(update)
            .map_err(Error::wallet)?;
        if mark_full_scan_done {
            self.completed_full_scan.store(true, Ordering::Release);
        }
        Ok(())
    }

    fn balance(&self) -> Result<Balance, Error> {
        let balance = self
            .inner
            .read()
            .map_err(|e| Error::consumer(format!("failed to get read lock: {e}")))?
            .balance();

        Ok(Balance {
            immature: balance.immature,
            trusted_pending: balance.trusted_pending,
            untrusted_pending: balance.untrusted_pending,
            confirmed: balance.confirmed,
        })
    }

    fn prepare_send_to_address(
        &self,
        address: Address,
        amount: Amount,
        fee_rate: FeeRate,
    ) -> Result<Psbt, Error> {
        let wallet = &mut self
            .inner
            .write()
            .map_err(|e| Error::consumer(format!("failed to get write lock: {e}")))?;
        let mut b = wallet.build_tx();
        b.ordering(TxOrdering::Untouched);
        b.add_recipient(address.script_pubkey(), amount);
        b.fee_rate(fee_rate);

        let psbt = b.finish().map_err(Error::wallet)?;

        Ok(psbt)
    }

    #[allow(deprecated)] // SignOptions deprecated in BDK 2.x; required until bitcoin::psbt migration.
    fn sign(&self, psbt: &mut Psbt) -> Result<bool, Error> {
        let options = SignOptions {
            trust_witness_utxo: true,
            ..SignOptions::default()
        };

        let finalized = self
            .inner
            .read()
            .map_err(|e| Error::consumer(format!("failed to get read lock: {e}")))?
            .sign(psbt, options)
            .map_err(Error::wallet)?;

        Ok(finalized)
    }

    fn select_coins(&self, target_amount: Amount) -> Result<UtxoCoinSelection, Error> {
        let wallet = self
            .inner
            .read()
            .map_err(|e| Error::consumer(format!("failed to get read lock: {e}")))?;

        // CPFP bumpers go into submitpackage with the unroll parent. An unconfirmed
        // fee-coin parent is not in that package, so bitcoind returns
        // package-not-child-with-unconfirmed-parents. Only spend confirmed UTXOs.
        let utxos = wallet.list_unspent();

        let mut selected_utxos = Vec::new();
        let mut total_selected = Amount::ZERO;
        let mut skipped_unconfirmed = 0u32;

        for utxo in utxos {
            if total_selected >= target_amount {
                break;
            }
            if !utxo.chain_position.is_confirmed() {
                skipped_unconfirmed += 1;
                continue;
            }

            let address = wallet
                .peek_address(utxo.keychain, utxo.derivation_index)
                .address;

            selected_utxos.push(SelectedUtxo {
                outpoint: utxo.outpoint,
                amount: utxo.txout.value,
                address,
            });

            total_selected += utxo.txout.value;
        }

        if total_selected < target_amount {
            return Err(Error::wallet(format!(
                "Insufficient confirmed funds: need {target_amount}, have {total_selected} \
                 (skipped {skipped_unconfirmed} unconfirmed UTXOs)"
            )));
        }

        let change_amount = total_selected - target_amount;

        Ok(UtxoCoinSelection {
            selected_utxos,
            total_selected,
            change_amount,
        })
    }
}

/// Same bound as `EsploraBlockchain` so one stuck Mutinynet request cannot hold a scan open.
const BUMPER_ESPLORA_HTTP_TIMEOUT_SECS: u64 = 15;

const BUMPER_FULL_SCAN_STOP_GAP: usize = 5;
const BUMPER_ESPLORA_PARALLEL_REQUESTS: usize = 5;
/// Full scan is bursty; match crypto (`FULL_SCAN_PARALLEL_REQUESTS = 2`) to reduce 429s.
const BUMPER_FULL_SCAN_PARALLEL_REQUESTS: usize = 2;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum BumperWalletScanKind {
    Full,
    Incremental,
}

/// Incremental sync of unused revealed SPKs (the displayed tip plus unused change).
pub(crate) fn unused_spk_sync_request(
    wallet: &BdkWallet,
    start_time: u64,
) -> bdk_wallet::chain::spk_client::SyncRequest<(KeychainKind, u32)> {
    use bdk_wallet::chain::keychain_txout::SyncRequestBuilderExt;
    use bdk_wallet::chain::spk_client::SyncRequest;
    SyncRequest::builder_at(start_time)
        .chain_tip(wallet.latest_checkpoint())
        .unused_spks_from_indexer(wallet.spk_index())
        .build()
}

/// Scripts that can still fund a CPFP child: unspent wallet outputs (including an
/// unconfirmed receive), plus unused change. Used bumper addresses with no remaining
/// output are omitted. Unused-only sync drops a script after that first unconfirmed
/// receive, so a later confirmation would never become balance.
pub(crate) fn spendable_spk_sync_request(
    wallet: &BdkWallet,
    start_time: u64,
) -> bdk_wallet::chain::spk_client::SyncRequest<(KeychainKind, u32)> {
    use bdk_wallet::chain::keychain_txout::SyncRequestBuilderExt;
    use bdk_wallet::chain::spk_client::SyncRequest;
    let indexer = wallet.spk_index();
    let unspent_spks = wallet.list_unspent().filter_map(|utxo| {
        let script = indexer.spk_at_index(utxo.keychain, utxo.derivation_index)?;
        Some(((utxo.keychain, utxo.derivation_index), script))
    });
    SyncRequest::builder_at(start_time)
        .chain_tip(wallet.latest_checkpoint())
        .unused_spks_from_indexer(indexer)
        .spks_with_indexes(unspent_spks)
        .build()
}

/// After the first successful full scan in this process, later `sync()` calls must not
/// walk unused HD gap via `/scripthash/.../txs`.
pub(crate) fn bumper_wallet_scan_kind(completed_full_scan: bool) -> BumperWalletScanKind {
    if completed_full_scan {
        BumperWalletScanKind::Incremental
    } else {
        BumperWalletScanKind::Full
    }
}

/// Treat the bumper as already full-scanned only when hydrate loaded a changeset
/// and that row's `fullScanDone` is set. An empty fallback must full-scan.
pub(crate) fn completed_full_scan_from_hydrate(full_scan_done: bool, used_empty: bool) -> bool {
    full_scan_done && !used_empty
}

/// A supplied changeset that did not load is a fallback, not a brand-new empty wallet.
pub(crate) fn bumper_changeset_hydrate_fell_back_to_empty(
    changeset_json: Option<&str>,
    used_empty: bool,
) -> bool {
    changeset_json.is_some() && used_empty
}

/// Align bumper BDK chain with crypto (`Testnet` → Testnet4).
pub(crate) fn bumper_bdk_network(network: Network) -> Network {
    match network {
        Network::Testnet => Network::Testnet4,
        Network::Bitcoin | Network::Testnet4 | Network::Signet | Network::Regtest => network,
    }
}

fn try_load_bip84_from_changeset(
    xprv: Xpriv,
    bdk_network: Network,
    changeset_json: &str,
) -> Result<Option<BdkWallet>, String> {
    let changeset: ChangeSet = serde_json::from_str(changeset_json)
        .map_err(|e| format!("parse bumper changeset JSON: {e}"))?;
    let external = bdk_wallet::template::Bip84(xprv, KeychainKind::External);
    let change = bdk_wallet::template::Bip84(xprv, KeychainKind::Internal);
    BdkWallet::load()
        .descriptor(KeychainKind::External, Some(external))
        .descriptor(KeychainKind::Internal, Some(change))
        .extract_keys()
        .check_network(bdk_network)
        .load_wallet_no_persist(changeset)
        .map_err(|e| format!("load bumper BIP84 changeset: {e}"))
}

/// Load a BIP84 wallet from changeset JSON, or create empty when missing/unusable.
/// Second value is `true` when the wallet was created empty (not loaded).
pub(crate) fn create_or_load_bip84_wallet(
    xprv: Xpriv,
    network: Network,
    changeset_json: Option<&str>,
) -> Result<(BdkWallet, bool)> {
    let bdk_network = bumper_bdk_network(network);
    if let Some(json) = changeset_json {
        match try_load_bip84_from_changeset(xprv, bdk_network, json) {
            Ok(Some(loaded)) => return Ok((loaded, false)),
            Ok(None) => {
                tracing::warn!(
                    "bumper BIP84 changeset hydrated to no wallet; creating empty wallet"
                );
            }
            Err(reason) => {
                tracing::warn!(
                    reason,
                    "bumper BIP84 changeset hydrate failed; creating empty wallet"
                );
            }
        }
    }
    let external = bdk_wallet::template::Bip84(xprv, KeychainKind::External);
    let change = bdk_wallet::template::Bip84(xprv, KeychainKind::Internal);
    let wallet = BdkWallet::create(external, change)
        .network(bdk_network)
        .create_wallet_no_persist()?;
    Ok((wallet, true))
}

#[cfg(test)]
mod bumper_wallet_scan_kind_tests {
    use super::{
        bumper_bdk_network, bumper_changeset_hydrate_fell_back_to_empty, bumper_wallet_scan_kind,
        completed_full_scan_from_hydrate, create_or_load_bip84_wallet, BumperWalletScanKind,
    };
    use bdk_wallet::KeychainKind;
    use bitcoin::absolute::LockTime;
    use bitcoin::bip32::Xpriv;
    use bitcoin::hashes::Hash;
    use bitcoin::transaction::Version;
    use bitcoin::Amount;
    use bitcoin::Network;
    use bitcoin::OutPoint;
    use bitcoin::Transaction;
    use bitcoin::TxIn;
    use bitcoin::TxOut;
    use bitcoin::Txid;

    fn test_xprv(network: Network) -> Xpriv {
        Xpriv::new_master(network, &[7u8; 32]).expect("xprv")
    }

    #[test]
    fn bumper_wallet_scan_kind_is_full_before_first_scan_and_incremental_after() {
        assert_eq!(bumper_wallet_scan_kind(false), BumperWalletScanKind::Full);
        assert_eq!(
            bumper_wallet_scan_kind(true),
            BumperWalletScanKind::Incremental
        );
    }

    #[test]
    fn bumper_wallet_scan_kind_is_incremental_when_hydrated_with_full_scan_done() {
        assert_eq!(
            bumper_wallet_scan_kind(completed_full_scan_from_hydrate(true, false)),
            BumperWalletScanKind::Incremental
        );
        assert_eq!(
            bumper_wallet_scan_kind(completed_full_scan_from_hydrate(false, false)),
            BumperWalletScanKind::Full
        );
        assert_eq!(
            bumper_wallet_scan_kind(completed_full_scan_from_hydrate(true, true)),
            BumperWalletScanKind::Full
        );
    }

    #[test]
    fn unusable_changeset_is_a_hydrate_fallback_and_missing_changeset_is_not() {
        assert!(!bumper_changeset_hydrate_fell_back_to_empty(None, true));
        assert!(!bumper_changeset_hydrate_fell_back_to_empty(
            Some("{}"),
            false
        ));
        assert!(bumper_changeset_hydrate_fell_back_to_empty(
            Some("not-json"),
            true
        ));
    }

    #[test]
    fn load_bip84_changeset_roundtrip_or_empty_on_invalid() {
        let xprv = test_xprv(Network::Signet);
        let (mut created, used_empty) =
            create_or_load_bip84_wallet(xprv, Network::Signet, None).expect("create");
        assert!(used_empty);
        let revealed = created.next_unused_address(KeychainKind::External).address;
        let changeset = created.take_staged().expect("staged after reveal");
        let changeset_json = serde_json::to_string(&changeset).expect("serialize");

        let (loaded, loaded_empty) =
            create_or_load_bip84_wallet(xprv, Network::Signet, Some(&changeset_json))
                .expect("load");
        assert!(!loaded_empty);
        assert_eq!(
            loaded.peek_address(KeychainKind::External, 0).address,
            revealed
        );

        for unusable in [Some(""), Some("{}"), Some("not-json")] {
            let (_, empty) =
                create_or_load_bip84_wallet(xprv, Network::Signet, unusable).expect("fallback");
            assert!(empty, "expected empty wallet for {unusable:?}");
        }
    }

    #[test]
    fn bumper_bdk_network_maps_testnet_to_testnet4() {
        assert_eq!(bumper_bdk_network(Network::Testnet), Network::Testnet4);
        assert_eq!(bumper_bdk_network(Network::Testnet4), Network::Testnet4);
        assert_eq!(bumper_bdk_network(Network::Signet), Network::Signet);
        assert_eq!(bumper_bdk_network(Network::Bitcoin), Network::Bitcoin);
        assert_eq!(bumper_bdk_network(Network::Regtest), Network::Regtest);
    }

    fn crypto_style_bip84_descriptor_strings(xprv: Xpriv) -> (String, String) {
        (
            format!("wpkh({xprv}/84'/1'/0'/0/*)"),
            format!("wpkh({xprv}/84'/1'/0'/1/*)"),
        )
    }

    #[test]
    fn crypto_style_wpkh_descriptor_changeset_loads_in_ark_bdk() {
        let xprv = test_xprv(Network::Signet);
        let (external, internal) = crypto_style_bip84_descriptor_strings(xprv);
        let mut crypto_wallet = bdk_wallet::Wallet::create(external, internal)
            .network(Network::Signet)
            .create_wallet_no_persist()
            .expect("crypto-style create");
        let revealed = crypto_wallet
            .next_unused_address(KeychainKind::External)
            .address;
        let changeset = crypto_wallet.take_staged().expect("staged");
        let changeset_json = serde_json::to_string(&changeset).expect("serialize");

        let (loaded, used_empty) =
            create_or_load_bip84_wallet(xprv, Network::Signet, Some(&changeset_json))
                .expect("load crypto-style changeset");
        assert!(
            !used_empty,
            "crypto-style wpkh(xprv/84'/…) changeset must load, not fall back to empty"
        );
        assert_eq!(
            loaded.peek_address(KeychainKind::External, 0).address,
            revealed
        );
    }

    #[test]
    fn bumper_full_scan_parallel_requests_matches_crypto() {
        assert_eq!(super::BUMPER_FULL_SCAN_PARALLEL_REQUESTS, 2);
    }

    #[test]
    fn unused_spk_sync_request_includes_next_unused_external() {
        let xprv = test_xprv(Network::Signet);
        let (mut wallet, _) =
            create_or_load_bip84_wallet(xprv, Network::Signet, None).expect("create");
        let unused = wallet.next_unused_address(KeychainKind::External).address;
        let mut request = super::unused_spk_sync_request(&wallet, 1);
        let scripts: Vec<_> = request
            .iter_spks_with_expected_txids()
            .map(|item| item.spk)
            .collect();
        assert!(
            scripts.contains(&unused.script_pubkey()),
            "unused-SPK sync must include the displayed next-unused address"
        );
        assert!(
            scripts.len() <= 2,
            "unused-SPK sync must not walk the full revealed HD set, got {}",
            scripts.len()
        );
    }

    #[test]
    fn spendable_spk_sync_request_omits_used_scripts_without_utxos() {
        let xprv = test_xprv(Network::Signet);
        let (mut wallet, _) =
            create_or_load_bip84_wallet(xprv, Network::Signet, None).expect("create");
        for _ in 0..30 {
            let revealed = wallet.next_unused_address(KeychainKind::External);
            wallet.mark_used(KeychainKind::External, revealed.index);
        }
        let used_script = wallet
            .peek_address(KeychainKind::External, 0)
            .address
            .script_pubkey();
        let mut request = super::spendable_spk_sync_request(&wallet, 1);
        let scripts: Vec<_> = request
            .iter_spks_with_expected_txids()
            .map(|item| item.spk)
            .collect();
        assert!(
            !scripts.contains(&used_script),
            "spendable sync must not rescan emptied bumper history"
        );
        assert!(
            scripts.len() < 30,
            "spendable sync walked too many scripts: {}",
            scripts.len()
        );
    }

    #[test]
    fn spendable_spk_sync_request_includes_unconfirmed_receive_script() {
        let xprv = test_xprv(Network::Signet);
        let (mut wallet, _) =
            create_or_load_bip84_wallet(xprv, Network::Signet, None).expect("create");
        let receive = wallet.next_unused_address(KeychainKind::External);
        let receive_script = receive.address.script_pubkey();
        let payment = Transaction {
            version: Version(2),
            lock_time: LockTime::ZERO,
            input: vec![TxIn {
                previous_output: OutPoint::new(Txid::from_byte_array([9u8; 32]), 0),
                ..Default::default()
            }],
            output: vec![TxOut {
                value: Amount::from_sat(50_000),
                script_pubkey: receive_script.clone(),
            }],
        };
        wallet.apply_unconfirmed_txs([(payment, 1u64)]);

        let mut unused = super::unused_spk_sync_request(&wallet, 1);
        let unused_scripts: Vec<_> = unused
            .iter_spks_with_expected_txids()
            .map(|item| item.spk)
            .collect();
        assert!(
            !unused_scripts.contains(&receive_script),
            "unused sync stops watching a script once an unconfirmed receive marks it used"
        );

        let mut spendable = super::spendable_spk_sync_request(&wallet, 1);
        let spendable_scripts: Vec<_> = spendable
            .iter_spks_with_expected_txids()
            .map(|item| item.spk)
            .collect();
        assert!(
            spendable_scripts.contains(&receive_script),
            "spendable sync must re-fetch an unconfirmed bumper receive so a later confirmation counts"
        );
    }
}
