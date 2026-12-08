mod autonomous;
mod balance;
mod boarding;
pub(crate) mod bumper_sync_policy;
pub(crate) mod intents;
pub(crate) mod mappers;
mod offboard;
mod offchain_balance;
#[cfg(test)]
mod offline_session_fixtures;
mod open;
mod operator_schedule;
mod operator_trust;
mod payments;
mod pending_exit;
mod persisted_dashboard;
mod receive;
mod signer_migration;
mod sync;
pub(crate) mod unilateral_exit;
mod vtxo;

pub use open::OpenArkadeSessionParams;

use std::cell::Cell;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use bumper_sync_policy::BumperWalletSyncPhase;

use ark_bdk_wallet::Wallet as ArkBdkWallet;
use ark_client::{Client, InMemorySwapStorage};
use ark_delegator::DelegatorClient;
use bitcoin::Network;

use crate::esplora_blockchain::EsploraBlockchain;
use crate::network::NetworkMode;
use crate::persistence::{JsonPersistenceDb, OperatorIdentity, SharedPersistenceDb};

/// Sent as the client name on ark-client 0.9.3. OfflineClientConfig in 0.12.0 has no name field.
#[allow(dead_code)]
pub(crate) const CLIENT_NAME: &str = "bitboard-pwa-wallet";
pub(crate) const BOLTZ_URL: &str = "https://api.boltz.exchange";
pub(crate) const CLIENT_TIMEOUT: Duration = Duration::from_secs(30);

pub type BumperWallet = ArkBdkWallet<SharedPersistenceDb>;
pub type ArkClient = Client<EsploraBlockchain, BumperWallet, InMemorySwapStorage>;

pub struct ArkadeSession {
    client: ArkClient,
    bumper_wallet: Arc<BumperWallet>,
    wallet_db: Arc<JsonPersistenceDb>,
    delegator: Option<DelegatorClient>,
    network_mode: NetworkMode,
    operator_identity: Mutex<OperatorIdentity>,
    autonomous_mode: Cell<bool>,
    /// Set when `discover_keys` failed, and for the whole background restore until its
    /// catch-up snapshot commits. Sends then use a live spendable list.
    offchain_key_discovery_failed: Cell<bool>,
    bumper_wallet_sync_phase: Cell<BumperWalletSyncPhase>,
    /// Serializes offchain snapshot merge and persist. HTTP stays outside this lock.
    vtxo_snapshot_apply: Mutex<()>,
}

impl ArkadeSession {
    pub(crate) fn network(&self) -> Network {
        self.network_mode.to_bitcoin_network()
    }

    pub(crate) fn persisted_operator_identity(&self) -> OperatorIdentity {
        self.operator_identity
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    pub(crate) fn set_persisted_operator_identity(&self, identity: OperatorIdentity) {
        *self
            .operator_identity
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = identity;
    }
}
