use serde::{Deserialize, Serialize};

use crate::outpoint::VirtualOutPoint;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OperatorSignerMigrationHintDto {
    pub previous_signer_pk_hex: String,
    pub deprecated_status: String,
    pub cutoff_unix: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenSessionResult {
    pub arkade_address: String,
    pub operator_signer_pk_hex: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub signer_migration_hint: Option<OperatorSignerMigrationHintDto>,
    /// Persisted bumper changeset was present but could not be loaded.
    pub bumper_hydrate_fell_back_to_empty: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SignerMigrationLegResultDto {
    pub migrated_count: u32,
    pub migrated_sats: u64,
    pub deferred_count: u32,
    pub deferred_sats: u64,
    pub oversized_count: u32,
    pub oversized_sats: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub settle_txid: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SignerMigrationResultDto {
    pub vtxo_leg: SignerMigrationLegResultDto,
    pub boarding_leg: SignerMigrationLegResultDto,
    pub pass_count: u32,
    pub migration_complete: bool,
    pub pass_cap_reached: bool,
    pub remaining_pre_cutoff_vtxo_count: u32,
    pub remaining_pre_cutoff_sats: u64,
    pub remaining_pre_cutoff_boarding_count: u32,
    pub settle_txids: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BalanceDto {
    /// Net spendable balance (offchain + bumper, minus collaborative exits still listed as spendable).
    pub confirmed_sats: u64,
    /// Net spendable offchain VTXO balance only (excludes on-chain bumper and boarding).
    pub offchain_spendable_sats: u64,
    /// Confirmed on-chain bumper wallet balance (P2A fees for unilateral exit only).
    pub onchain_bumper_sats: u64,
    /// Portfolio-style total: offchain (spendable + recoverable settleable + recoverable pending
    /// operator sweep + pending recovery due to expired signer) plus confirmed on-chain bumper sats and unconfirmed
    /// boarding UTXOs. Excludes unconfirmed bumper-wallet UTXOs
    /// (`trusted_pending` / `untrusted_pending` from the on-chain wallet); those are not
    /// spendable for Ark operations until confirmed.
    pub total_sats: u64,
    /// On-chain boarding UTXOs confirmed and ready to settle into VTXOs.
    pub boarding_spendable_sats: u64,
    /// On-chain boarding UTXOs awaiting confirmation.
    pub boarding_pending_sats: u64,
    /// VTXOs unrolled on-chain awaiting timelock completion (unilateral exit). Informational in the
    /// UI — not subtracted from net spendable after unroll (see wallet model doc).
    pub unilateral_exit_in_progress_sats: u64,
    /// VTXOs submitted for collaborative exit but still spendable in the last snapshot. Subtracted
    /// from net spendable until operator sync clears the pending deduction.
    pub offboard_in_progress_sats: u64,
    /// Funds locked under a deprecated operator signer past cooperative migration cutoff.
    pub pending_recovery_due_to_expired_signer_sats: u64,
    /// Swept or sub-dust VTXOs the user can batch-settle now.
    pub recoverable_settleable_sats: u64,
    /// Count of VTXOs in [`BalanceDto::recoverable_settleable_sats`].
    pub recoverable_settleable_vtxo_count: u32,
    /// Client-expired VTXOs awaiting operator sweep before batch settlement is safe.
    pub recoverable_pending_operator_sweep_sats: u64,
    /// Count of VTXOs in [`BalanceDto::recoverable_pending_operator_sweep_sats`].
    pub recoverable_pending_operator_sweep_vtxo_count: u32,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub pending_batch_intents: Vec<PendingBatchIntentDto>,
}

/// Dashboard shown at session open, before any Esplora or operator list.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedDashboardDto {
    pub balance: BalanceDto,
    pub payments: Vec<PaymentRowDto>,
    pub receive_address: String,
}

/// Live balance and history from one boarding address listing.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveDashboardDto {
    pub balance: BalanceDto,
    pub payments: Vec<PaymentRowDto>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OperatorSyncResultDto {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key_discovery_warning: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub exiting_vtxo_warning: Option<String>,
    #[serde(default)]
    pub operator_config_trust_pending: bool,
    /// Host should run a background full VTXO list. User-facing sync already returned.
    #[serde(default)]
    pub full_reconcile_due: bool,
    /// The awaited sync used the persisted cursor and did not call `discover_keys`.
    #[serde(default)]
    pub skipped_key_discovery: bool,
}

/// Result of background key discovery plus an optional full VTXO list in the same flight.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackgroundKeyDiscoveryResultDto {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key_discovery_warning: Option<String>,
    /// Catch-up merge warning (exiting VTXOs, exit materials). Discovery itself succeeded.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sync_warning: Option<String>,
    pub key_discovery_completed: bool,
    pub operator_trust_pending: bool,
}

/// Result of a background full VTXO list. `operator_trust_pending` is not a completed reconcile.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FullVtxoListReconcileResultDto {
    pub operator_trust_pending: bool,
}

impl BackgroundKeyDiscoveryResultDto {
    pub(crate) fn completed_with_sync_warning(sync_warning: Option<String>) -> Self {
        Self {
            key_discovery_warning: None,
            sync_warning,
            key_discovery_completed: true,
            operator_trust_pending: false,
        }
    }

    pub(crate) fn failed(warning: String) -> Self {
        Self {
            key_discovery_warning: Some(warning),
            sync_warning: None,
            key_discovery_completed: false,
            operator_trust_pending: false,
        }
    }

    /// Discovery ran, but the catch-up snapshot was not persisted.
    /// The send guard stays set and a previous key-discovery warning stays up.
    pub(crate) fn trust_pending() -> Self {
        Self {
            key_discovery_warning: None,
            sync_warning: None,
            key_discovery_completed: false,
            operator_trust_pending: true,
        }
    }
}

impl FullVtxoListReconcileResultDto {
    pub(crate) fn completed() -> Self {
        Self {
            operator_trust_pending: false,
        }
    }

    pub(crate) fn operator_trust_pending() -> Self {
        Self {
            operator_trust_pending: true,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OperatorTrustStatusDto {
    pub operator_trust_pending: bool,
    pub reviewing_in_autonomous: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub accepted_digest: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pending_digest: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OperatorConfigDiffEntryDto {
    pub field_key: String,
    pub field_label: String,
    pub accepted_value: String,
    pub pending_value: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OperatorConfigDiffResultDto {
    pub entries: Vec<OperatorConfigDiffEntryDto>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OperatorInfoFieldDto {
    pub field_key: String,
    pub field_label: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OperatorInfoViewDto {
    pub accepted_fields: Vec<OperatorInfoFieldDto>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pending_fields: Option<Vec<OperatorInfoFieldDto>>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OperatorScheduledSessionDto {
    pub next_start_time: i64,
    pub next_end_time: i64,
    pub period: i64,
    pub duration: i64,
    pub in_progress: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutonomousModeStatusDto {
    pub active: bool,
    pub eligible_count: u32,
    pub materials_ready_count: u32,
    pub materials_missing_count: u32,
    pub cached_operator_info_present: bool,
    pub operator_trust_pending: bool,
    pub can_exit_autonomous: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VtxoExpiryStatusDto {
    /// Unix seconds; earliest `expires_at` among unspent VTXOs still on the offchain path.
    pub earliest_expires_at: Option<i64>,
    /// Count of VTXOs in the renewal window (same threshold as manual renew).
    pub expiring_soon_count: u32,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum VtxoClassificationDto {
    PreConfirmed,
    Confirmed,
    RecoverableSettleable,
    RecoverablePendingOperatorSweep,
    PendingRecoveryDueToExpiredSigner,
    Exiting,
    Finalized,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VtxoRowDto {
    pub id: String,
    pub amount_sats: u64,
    pub created_at: i64,
    pub expires_at: i64,
    pub classification: VtxoClassificationDto,
    pub is_preconfirmed: bool,
    pub is_recoverable: bool,
    pub is_unrolled: bool,
    pub is_swept: bool,
    pub is_spent: bool,
    /// Cached unilateral-exit chain + PSBTs are stored locally for this VTXO.
    pub is_unilateral_exit_prepared: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VtxoListResultDto {
    pub rows: Vec<VtxoRowDto>,
    pub from_snapshot_synced_at: Option<i64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DelegateInfoDto {
    pub pubkey: String,
    pub fee: u64,
    pub delegator_address: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PaymentRowDto {
    pub direction: String,
    pub amount_sats: u64,
    pub timestamp: i64,
    pub txid: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub memo: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DelegateSpendableResult {
    pub delegated: u32,
    pub failed: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_message: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FinalizePendingResult {
    pub finalized: u32,
    pub pending: u32,
    /// Sats locked by pending payments whose checkpoints matched nothing this wallet can rebuild.
    pub unmatched_pending_sats: u64,
    /// How many such payments were left unfinalized.
    pub unmatched_pending_count: u32,
    /// Ark transaction ids of those payments, in the order they were found.
    pub unmatched_pending_ark_txids: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum VirtualStatusState {
    Spent,
    Unrolled,
    Preconfirmed,
    Recoverable,
    Settled,
}

impl VirtualStatusState {
    #[cfg(not(target_arch = "wasm32"))]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Spent => "spent",
            Self::Unrolled => "unrolled",
            Self::Preconfirmed => "preconfirmed",
            Self::Recoverable => "recoverable",
            Self::Settled => "settled",
        }
    }

    pub(crate) fn from_spent_and_unrolled(is_spent: bool, is_unrolled: bool) -> Self {
        Self::from_flags(is_spent, is_unrolled, false, false)
    }

    pub(crate) fn from_flags(
        is_spent: bool,
        is_unrolled: bool,
        is_preconfirmed: bool,
        is_recoverable: bool,
    ) -> Self {
        if is_spent {
            Self::Spent
        } else if is_unrolled {
            Self::Unrolled
        } else if is_preconfirmed {
            Self::Preconfirmed
        } else if is_recoverable {
            Self::Recoverable
        } else {
            Self::Settled
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExitCandidateDto {
    pub id: String,
    pub txid: String,
    pub vout: u32,
    pub amount_sats: u64,
    pub virtual_status_state: VirtualStatusState,
    pub is_recoverable: bool,
    pub is_unrolled: bool,
    pub can_start_unroll: bool,
    pub can_complete: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnilateralExitInProgressDto {
    pub id: String,
    pub txid: String,
    pub vout: u32,
    pub amount_sats: u64,
    pub virtual_status_state: VirtualStatusState,
    pub can_complete: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub started_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub phase: Option<crate::persistence::VtxoExitPhase>,
    /// Unix time when a time-based CSV becomes spendable. Set only while the row is waiting.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub csv_ready_at_unix_seconds: Option<u64>,
    /// Confirmations still required for a block-based CSV. Set only while the row is waiting.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub csv_confirmations_remaining: Option<u64>,
}

#[derive(Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct VtxoExitRecordDto {
    pub txid: String,
    pub vout: u32,
    pub amount_sats: u64,
    pub phase: crate::persistence::VtxoExitPhase,
    pub tagged_at: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MissingBlocktimeCompletionInputDto {
    pub virtual_txid: String,
    pub on_chain_txid: String,
    pub on_chain_vout: u32,
    pub amount_sats: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnilateralExitCompletionFeeEstimateDto {
    pub selected_total_sats: u64,
    pub estimated_fee_sats: u64,
    pub estimated_receive_sats: u64,
    pub fee_rate_sat_per_vb: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub estimate_error: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub missing_blocktime_inputs: Vec<MissingBlocktimeCompletionInputDto>,
}

/// Operator CSV delay for the complete-page waiting banner. Does not Esplora-scan.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnilateralExitTimelockDto {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unilateral_exit_timelock_blocks: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unilateral_exit_timelock_seconds: Option<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OnchainBumperInfoDto {
    pub address: String,
    pub balance_sats: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unilateral_exit_timelock_blocks: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unilateral_exit_timelock_seconds: Option<u64>,
    /// True when this `onchain_bumper_info` call will start a wallet-wide bumper scan.
    pub needs_bumper_wallet_sync: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardingStatusDto {
    pub boarding_address: String,
    pub tracked_addresses: Vec<String>,
    pub spendable_sats: u64,
    pub pending_sats: u64,
    pub expired_sats: u64,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub pending_batch_intents: Vec<PendingBatchIntentDto>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub finalized_commitment_txid: Option<String>,
}

pub const BATCH_JOIN_STATUS_COMPLETED: &str = "completed";
pub const BATCH_JOIN_STATUS_WAITING: &str = "waiting_for_operator";

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PendingBatchOutpointDto {
    pub txid: String,
    pub vout: u32,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PendingBatchIntentDto {
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub intent_id: Option<String>,
    pub amount_sats: u64,
    pub registered_at: i64,
    pub onchain_outpoints: Vec<PendingBatchOutpointDto>,
    pub vtxo_outpoints: Vec<PendingBatchOutpointDto>,
    pub lifecycle_phase: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub destination_address: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingBatchIntentActionParams {
    #[serde(default)]
    pub onchain_outpoints: Vec<PendingBatchOutpointDto>,
    #[serde(default)]
    pub vtxo_outpoints: Vec<PendingBatchOutpointDto>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BatchJoinResultDto {
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub commitment_txid: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pending_intent: Option<PendingBatchIntentDto>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IntentFeeConfiguredDto {
    pub offchain_input: bool,
    pub onchain_input: bool,
    pub offchain_output: bool,
    pub onchain_output: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OffboardFeeEstimateDto {
    /// Echo of operator getInfo `txFeeRate` (wire type is string). Unused for fee math —
    /// cooperative estimates use ark-fees CEL on intent programs; shown in the UI only.
    pub tx_fee_rate: String,
    pub intent_fee_configured: IntentFeeConfiguredDto,
    pub estimated_total_fee_sats: Option<u64>,
    pub estimated_receive_sats: Option<u64>,
    /// Ark change VTXO left after the reserved fee. Zero when the exit is a single on-chain output.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub change_sats: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub estimate_error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub estimate_error_code: Option<&'static str>,
}

/// [`OffboardFeeEstimateDto::estimate_error_code`] when cooperative inputs are empty
/// or otherwise insufficient for the requested exit amount.
pub const OFFBOARD_ESTIMATE_ERROR_INSUFFICIENT_COOPERATIVE_INPUTS: &str =
    "insufficient_cooperative_inputs";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoverableVtxoFeeEstimateDto {
    pub recoverable_vtxo_count: u32,
    pub recoverable_total_sats: u64,
    /// Echo of operator getInfo `txFeeRate`. Unused for fee math (see [`OffboardFeeEstimateDto::tx_fee_rate`]).
    pub tx_fee_rate: String,
    pub intent_fee_configured: IntentFeeConfiguredDto,
    pub estimated_total_fee_sats: Option<u64>,
    pub estimated_receive_sats: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub estimate_error: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenSessionParams {
    pub mnemonic: String,
    pub network_mode: String,
    pub arkade_server_url: String,
    pub delegator_url: String,
    pub esplora_url: String,
    #[serde(default)]
    pub sdk_persistence_json: Option<String>,
    #[serde(default)]
    pub bumper_changeset_json: Option<String>,
    #[serde(default)]
    pub bumper_full_scan_done: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OffboardFeeEstimateParams {
    pub destination_address: String,
    #[serde(default)]
    pub amount_sats: Option<u64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SendPaymentParams {
    pub address: String,
    pub amount_sats: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OffboardParams {
    pub destination_address: String,
    pub amount_sats: Option<u64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompleteUnilateralExitParams {
    pub vtxo_outpoints: Vec<VirtualOutPoint>,
    pub destination_address: String,
    #[serde(default)]
    pub fee_rate_sat_per_vb: Option<f64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnilateralExitCompletionFeeEstimateParams {
    pub vtxo_outpoints: Vec<VirtualOutPoint>,
    pub destination_address: String,
    #[serde(default)]
    pub fee_rate_sat_per_vb: Option<f64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnilateralExitTopologyParams {
    #[serde(default)]
    pub vtxo_outpoints: Vec<VirtualOutPoint>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnilateralExitTopologyNodeDto {
    pub txid: String,
    pub tx_type: String,
    pub spends: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnilateralExitHostOutpointDto {
    pub txid: String,
    pub vout: u32,
    pub amount_sats: u64,
    pub is_unrolled: bool,
    pub expires_at: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnilateralExitTopologyDto {
    pub nodes: Vec<UnilateralExitTopologyNodeDto>,
    pub leaf_outpoints: Vec<VirtualOutPoint>,
    pub host_outpoints: Vec<UnilateralExitHostOutpointDto>,
    pub exit_branch_txids: Vec<String>,
    pub commitment_txids: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnilateralExitBatchEstimateParams {
    pub vtxo_outpoints: Vec<VirtualOutPoint>,
    #[serde(default)]
    pub fee_rate_sat_per_vb: Option<f64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnilateralExitBatchEstimateDto {
    pub projected_unroll_steps: u32,
    pub estimated_package_fee_sats: u64,
    pub fee_rate_sat_per_vb: f64,
    pub bumper_balance_sats: u64,
    pub bumper_sufficient: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub estimate_error: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProceedUnilateralExitStepParams {
    pub vtxo_outpoints: Vec<VirtualOutPoint>,
    pub fee_rate_sat_per_vb: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnilateralExitProgressParams {
    pub vtxo_outpoints: Vec<VirtualOutPoint>,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum UnilateralExitPhase {
    Idle,
    Waiting,
    Complete,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum UnilateralExitNodeStatusKind {
    Pending,
    InProgress,
    Confirmed,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnilateralExitLeafStatusDto {
    pub txid: String,
    pub vout: u32,
    pub confirmations: u64,
    pub is_unrolled: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnilateralExitNodeStatusDto {
    pub txid: String,
    pub confirmations: u64,
    pub status: UnilateralExitNodeStatusKind,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProceedUnilateralExitStepResultDto {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub step_txid: Option<String>,
    pub step_index: u32,
    pub total_steps: u32,
    pub phase: UnilateralExitPhase,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_step_waiting_since: Option<i64>,
    /// `true` when the active step is relayed (`/raw`) or `proceed` stamped a wait record (regtest mempool).
    pub current_step_tx_relayed: bool,
    pub node_statuses: Vec<UnilateralExitNodeStatusDto>,
    pub leaf_statuses: Vec<UnilateralExitLeafStatusDto>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnilateralExitProgressDto {
    pub step_index: u32,
    pub total_steps: u32,
    pub phase: UnilateralExitPhase,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_step_waiting_since: Option<i64>,
    /// `true` when the active step is relayed (`/raw`) or `proceed` stamped a wait record (regtest mempool).
    pub current_step_tx_relayed: bool,
    pub node_statuses: Vec<UnilateralExitNodeStatusDto>,
    pub leaf_statuses: Vec<UnilateralExitLeafStatusDto>,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum UnilateralExitJobViabilityKind {
    Ok,
    AspSweptTargets,
    BranchFundingLost,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnilateralExitJobViabilityDto {
    pub status: UnilateralExitJobViabilityKind,
    pub reason_code: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail_message: Option<String>,
    pub offending_outpoints: Vec<VirtualOutPoint>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UnilateralExitLeafOutpointDto {
    pub txid: String,
    pub vout: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UnilateralExitJobDto {
    pub selected_leaf_outpoints: Vec<UnilateralExitLeafOutpointDto>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub current_step_relayed_since_unix: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub job_started_at_unix: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UnilateralExitAutomationPrefsDto {
    pub enabled: bool,
    pub fee_preset_label: String,
    pub max_fee_rate_sat_per_vb: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UnilateralExitFailureDto {
    pub selected_leaf_outpoints: Vec<UnilateralExitLeafOutpointDto>,
    pub job_started_at_unix: i64,
    pub detected_at_unix: i64,
    pub reason_code: String,
    pub detail_message: String,
    #[serde(default)]
    pub vtxo_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UnilateralExitFrontendPersistenceDto {
    pub job: UnilateralExitJobDto,
    pub automation_prefs: UnilateralExitAutomationPrefsDto,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_failure: Option<UnilateralExitFailureDto>,
}
