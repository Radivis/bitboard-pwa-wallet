use crate::persistence::{
    BITBOARD_ARKADE_PERSISTENCE_VERSION, BitboardArkadePersistence, BoardingOutputSnapshot,
    HostTxObservationRecord, JsonPersistenceDb, MIN_SUPPORTED_ARKADE_PERSISTENCE_IMPORT_VERSION,
    OperatorIdentity, OperatorSignerMigrationHint, PendingBatchIntentKind,
    PendingBatchIntentLifecyclePhase, PendingBatchIntentRecord, PendingBatchOutpointRecord,
    PendingExitDeductionRecord, PendingExitKind, UnilateralExitAutomationPrefsRecord,
    UnilateralExitFailureRecord, UnilateralExitFrontendPersistence, UnilateralExitJobRecord,
    UnilateralExitLeafOutpointRecord, VtxoExitPhase, VtxoExitRecord, network_label,
    operator_identity_for_connected_signer, pending_batch_record_overlaps_outpoints,
    persisted_operator_identity_for_open, validate_operator_identity, vtxo_exit_record_key,
};
use crate::session::unilateral_exit::vtxo_exit::heal_vtxo_exit_records_from_legacy;
use ark_core::BoardingOutput;
use ark_core::server::{DeprecatedSigner, Info};
use bitcoin::address::NetworkUnchecked;
use bitcoin::secp256k1::{PublicKey, Secp256k1, SecretKey};
use bitcoin::{Amount, Network, ScriptBuf, Sequence, XOnlyPublicKey};
use std::collections::HashMap;
use std::str::FromStr;

const PK_CURRENT: &str = "0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798";
const PK_DEPRECATED: &str = "02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5";
const PK_UNKNOWN: &str = "030192e796452d6df9697c280542e1560557bcf79a347d925895043136225c7cb4";

fn public_key(hex: &str) -> PublicKey {
    PublicKey::from_str(hex).expect("valid key")
}

fn xonly(hex: &str) -> XOnlyPublicKey {
    public_key(hex).x_only_public_key().0
}

fn test_server_info(current_hex: &str, deprecated: Vec<(&str, i64)>) -> Info {
    let dummy_address: bitcoin::Address<NetworkUnchecked> =
        "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx"
            .parse()
            .unwrap();
    Info {
        version: "1".into(),
        signer_pk: public_key(current_hex),
        forfeit_pk: public_key(current_hex),
        forfeit_address: dummy_address.assume_checked(),
        checkpoint_tapscript: ScriptBuf::new(),
        network: Network::Signet,
        session_duration: 0,
        unilateral_exit_delay: bitcoin::Sequence::ZERO,
        boarding_exit_delay: bitcoin::Sequence::ZERO,
        utxo_min_amount: None,
        utxo_max_amount: None,
        vtxo_min_amount: None,
        vtxo_max_amount: None,
        dust: Amount::ZERO,
        fees: None,
        scheduled_session: None,
        deprecated_signers: deprecated
            .into_iter()
            .map(|(key, cutoff)| DeprecatedSigner {
                pk: public_key(key),
                cutoff_date: cutoff,
            })
            .collect(),
        service_status: HashMap::new(),
        digest: String::new(),
        max_tx_weight: 0,
        max_op_return_outputs: 0,
    }
}

#[test]
fn network_label_maps_bitcoin_networks() {
    assert_eq!(network_label(Network::Bitcoin), "bitcoin");
    assert_eq!(network_label(Network::Signet), "signet");
}

#[test]
fn persisted_operator_identity_for_open_keeps_deprecated_signer_while_migration_pending() {
    let connected = xonly(PK_CURRENT);
    let hint = OperatorSignerMigrationHint {
        previous_signer_pk_hex: xonly(PK_DEPRECATED).to_string(),
        deprecated_status: "migratable".to_string(),
        cutoff_unix: 2_000_000,
    };

    let identity = persisted_operator_identity_for_open(&Some(hint), connected, Network::Signet);

    assert_eq!(identity.signer_pk_hex, xonly(PK_DEPRECATED).to_string());
    assert_eq!(identity.network, network_label(Network::Signet));
}

#[test]
fn persisted_operator_identity_for_open_uses_connected_signer_when_no_migration_hint() {
    let connected = xonly(PK_CURRENT);

    let identity = persisted_operator_identity_for_open(&None, connected, Network::Signet);

    assert_eq!(
        identity,
        operator_identity_for_connected_signer(connected, Network::Signet)
    );
}

#[test]
fn validate_operator_identity_accepts_matching_identity() {
    let signer = xonly(PK_CURRENT);
    let stored = OperatorIdentity {
        signer_pk_hex: signer.to_string(),
        network: network_label(Network::Signet),
    };
    let info = test_server_info(PK_CURRENT, vec![]);
    let now = 1_000_000i64;

    assert_eq!(
        validate_operator_identity(Some(&stored), &info, Network::Signet, now),
        Ok(None)
    );
    assert_eq!(
        validate_operator_identity(None, &info, Network::Signet, now),
        Ok(None)
    );
}

#[test]
fn validate_operator_identity_accepts_deprecated_stored_signer() {
    let stored = OperatorIdentity {
        signer_pk_hex: xonly(PK_DEPRECATED).to_string(),
        network: network_label(Network::Signet),
    };
    let info = test_server_info(PK_CURRENT, vec![(PK_DEPRECATED, 2_000_000)]);
    let now = 1_000_000i64;

    let hint = validate_operator_identity(Some(&stored), &info, Network::Signet, now)
        .expect("deprecated signer should open for migration");

    assert_eq!(
        hint,
        Some(OperatorSignerMigrationHint {
            previous_signer_pk_hex: stored.signer_pk_hex.clone(),
            deprecated_status: "migratable".to_string(),
            cutoff_unix: 2_000_000,
        })
    );
}

#[test]
fn validate_operator_identity_accepts_expired_deprecated_signer_for_recovery() {
    let stored = OperatorIdentity {
        signer_pk_hex: xonly(PK_DEPRECATED).to_string(),
        network: network_label(Network::Signet),
    };
    let info = test_server_info(PK_CURRENT, vec![(PK_DEPRECATED, 500_000)]);
    let now = 1_000_000i64;

    let hint = validate_operator_identity(Some(&stored), &info, Network::Signet, now)
        .expect("post-cutoff deprecated signer should still open");

    assert_eq!(
        hint.as_ref().map(|h| h.deprecated_status.as_str()),
        Some("expired")
    );
}

#[test]
fn validate_operator_identity_rejects_unknown_signer() {
    let stored = OperatorIdentity {
        signer_pk_hex: xonly(PK_UNKNOWN).to_string(),
        network: network_label(Network::Signet),
    };
    let info = test_server_info(PK_CURRENT, vec![(PK_DEPRECATED, 2_000_000)]);
    let now = 1_000_000i64;

    let error = validate_operator_identity(Some(&stored), &info, Network::Signet, now)
        .expect_err("unknown signer");
    assert!(error.contains("not recognized by the connected operator"));
    assert!(error.contains("different Arkade service provider"));
}

#[test]
fn validate_operator_identity_rejects_network_mismatch() {
    let signer = xonly(PK_CURRENT);
    let stored = OperatorIdentity {
        signer_pk_hex: signer.to_string(),
        network: network_label(Network::Bitcoin),
    };
    let info = test_server_info(PK_CURRENT, vec![]);

    let error = validate_operator_identity(Some(&stored), &info, Network::Signet, 0)
        .expect_err("mismatched network");
    assert!(error.contains("does not match session network"));
}

#[test]
fn persistence_round_trip_json() {
    let identity = OperatorIdentity {
        signer_pk_hex: "02abc".to_string(),
        network: network_label(Network::Signet),
    };
    let envelope = BitboardArkadePersistence::empty(identity.clone());
    let json = serde_json::to_string(&envelope).expect("serialize");
    let parsed = BitboardArkadePersistence::parse_import(Some(&json));
    assert_eq!(parsed.operator_identity.as_ref(), Some(&identity));
    assert!(!parsed.autonomous_mode);
}

#[test]
fn shared_db_default_snapshot() {
    let db = JsonPersistenceDb::default();
    assert!(db.snapshot().boarding_outputs.is_empty());
}

#[test]
fn persistence_export_version_is_current() {
    let identity = OperatorIdentity {
        signer_pk_hex: "02abc".to_string(),
        network: network_label(Network::Signet),
    };
    let envelope = BitboardArkadePersistence::empty(identity);
    assert_eq!(envelope.version, BITBOARD_ARKADE_PERSISTENCE_VERSION);
    let json = serde_json::to_value(&envelope).expect("serialize");
    assert!(json.get("swap_storage").is_none());
}

#[test]
fn persistence_unknown_version_defaults_empty_wallet_db() {
    // v2 was a pre-production prototype format; production wallets only use v3.
    let legacy_v2_json = r#"{"version":2,"engine":"ark-rs","ark_sdk_version":"0.9.2","wallet_db":{"boarding_outputs":[],"secret_keys_by_owner_pk_hex":{}},"swap_storage":{}}"#;
    let parsed = BitboardArkadePersistence::parse_import(Some(legacy_v2_json));
    assert!(parsed.operator_identity.is_none());
    assert_eq!(parsed.wallet_db.offchain_next_derivation_index, 0);
    assert!(parsed.wallet_db.boarding_outputs.is_empty());
}

#[test]
fn persistence_v1_json_defaults_empty_wallet_db() {
    // v1 was a pre-production prototype envelope; reject and start empty.
    let v1 = r#"{"version":1,"wallet":{},"contract":{}}"#;
    let parsed = BitboardArkadePersistence::parse_import(Some(v1));
    assert!(parsed.operator_identity.is_none());
    assert!(parsed.wallet_db.boarding_outputs.is_empty());
}

#[test]
fn persistence_import_export_preserves_offchain_next_derivation_index() {
    let identity = OperatorIdentity {
        signer_pk_hex: "02abc".to_string(),
        network: network_label(Network::Signet),
    };
    let mut envelope = BitboardArkadePersistence::empty(identity);
    envelope.wallet_db.offchain_next_derivation_index = 2;

    let json = serde_json::to_string(&envelope).expect("serialize");
    let parsed = BitboardArkadePersistence::parse_import(Some(&json));

    assert_eq!(parsed.wallet_db.offchain_next_derivation_index, 2);
}

#[test]
fn persistence_round_trips_pending_batch_intent() {
    use crate::persistence::{
        PendingBatchIntentKind, PendingBatchIntentRecord, PendingBatchOutpointRecord,
    };

    let identity = OperatorIdentity {
        signer_pk_hex: "02abc".to_string(),
        network: network_label(Network::Signet),
    };
    let mut envelope = BitboardArkadePersistence::empty(identity);
    envelope.wallet_db.pending_batch_intents = vec![PendingBatchIntentRecord {
        kind: PendingBatchIntentKind::Board,
        intent_id: Some("intent-abc".to_string()),
        onchain_outpoints: vec![PendingBatchOutpointRecord {
            txid: "aa".repeat(32),
            vout: 1,
        }],
        vtxo_outpoints: Vec::new(),
        amount_sats: 50_000,
        registered_at: 1_700_000_000,
        destination_address: Some("tb1qexit".to_string()),
        lifecycle_phase: crate::persistence::PendingBatchIntentLifecyclePhase::TimedOut,
    }];

    let json = serde_json::to_string(&envelope).expect("serialize");
    let parsed = BitboardArkadePersistence::parse_import(Some(&json));
    assert_eq!(parsed.wallet_db.pending_batch_intents.len(), 1);
    assert_eq!(
        parsed.wallet_db.pending_batch_intents[0]
            .intent_id
            .as_deref(),
        Some("intent-abc")
    );
    assert_eq!(
        parsed.wallet_db.pending_batch_intents[0].onchain_outpoints[0].vout,
        1
    );
    assert_eq!(
        parsed.wallet_db.pending_batch_intents[0]
            .destination_address
            .as_deref(),
        Some("tb1qexit")
    );
    assert_eq!(
        parsed.wallet_db.pending_batch_intents[0].lifecycle_phase,
        crate::persistence::PendingBatchIntentLifecyclePhase::TimedOut
    );
}

#[test]
fn missing_lifecycle_phase_deserializes_as_timed_out() {
    let identity = OperatorIdentity {
        signer_pk_hex: "02abc".to_string(),
        network: network_label(Network::Signet),
    };
    let envelope = BitboardArkadePersistence::empty(identity);
    let json = serde_json::to_string(&envelope).expect("serialize");
    let mut value: serde_json::Value = serde_json::from_str(&json).expect("parse envelope json");
    value["wallet_db"]["pending_batch_intents"] = serde_json::json!([{
        "kind": "board",
        "intent_id": "legacy",
        "onchain_outpoints": [],
        "vtxo_outpoints": [],
        "amount_sats": 1,
        "registered_at": 1
    }]);
    let parsed: BitboardArkadePersistence =
        serde_json::from_value(value).expect("deserialize without lifecycle_phase");
    assert_eq!(
        parsed.wallet_db.pending_batch_intents[0].lifecycle_phase,
        crate::persistence::PendingBatchIntentLifecyclePhase::TimedOut
    );
}

#[test]
fn destination_address_round_trips_on_pending_batch_intent() {
    use crate::persistence::{
        PendingBatchIntentKind, PendingBatchIntentRecord, PendingBatchOutpointRecord,
    };

    let identity = OperatorIdentity {
        signer_pk_hex: "02abc".to_string(),
        network: network_label(Network::Signet),
    };
    let mut envelope = BitboardArkadePersistence::empty(identity);
    envelope.wallet_db.pending_batch_intents = vec![PendingBatchIntentRecord {
        kind: PendingBatchIntentKind::Offboard,
        intent_id: Some("intent-exit".to_string()),
        onchain_outpoints: Vec::new(),
        vtxo_outpoints: vec![PendingBatchOutpointRecord {
            txid: "bb".repeat(32),
            vout: 0,
        }],
        amount_sats: 12_000,
        registered_at: 2,
        destination_address: Some("tb1qcollab".to_string()),
        lifecycle_phase: crate::persistence::PendingBatchIntentLifecyclePhase::TimedOut,
    }];
    let json = serde_json::to_string(&envelope).expect("serialize");
    let parsed = BitboardArkadePersistence::parse_import(Some(&json));
    assert_eq!(
        parsed.wallet_db.pending_batch_intents[0]
            .destination_address
            .as_deref(),
        Some("tb1qcollab")
    );
}

fn sample_pending_record(
    kind: PendingBatchIntentKind,
    intent_id: &str,
    onchain_vout: Option<u32>,
    vtxo_vout: Option<u32>,
) -> PendingBatchIntentRecord {
    PendingBatchIntentRecord {
        kind,
        intent_id: Some(intent_id.to_string()),
        onchain_outpoints: onchain_vout
            .map(|vout| PendingBatchOutpointRecord {
                txid: "aa".repeat(32),
                vout,
            })
            .into_iter()
            .collect(),
        vtxo_outpoints: vtxo_vout
            .map(|vout| PendingBatchOutpointRecord {
                txid: "bb".repeat(32),
                vout,
            })
            .into_iter()
            .collect(),
        amount_sats: 1,
        registered_at: 1,
        destination_address: None,
        lifecycle_phase: crate::persistence::PendingBatchIntentLifecyclePhase::TimedOut,
    }
}

#[test]
fn upsert_pending_batch_intent_keeps_disjoint_records() {
    let db = JsonPersistenceDb::default();
    db.upsert_pending_batch_intent(sample_pending_record(
        PendingBatchIntentKind::Board,
        "board",
        Some(1),
        None,
    ));
    db.upsert_pending_batch_intent(sample_pending_record(
        PendingBatchIntentKind::Recover,
        "recover",
        None,
        Some(0),
    ));
    let pending = db.pending_batch_intents();
    assert_eq!(pending.len(), 2);
    assert!(
        pending
            .iter()
            .any(|record| record.intent_id.as_deref() == Some("board"))
    );
    assert!(
        pending
            .iter()
            .any(|record| record.intent_id.as_deref() == Some("recover"))
    );
}

#[test]
fn upsert_pending_batch_intent_replaces_overlapping_record() {
    let db = JsonPersistenceDb::default();
    db.upsert_pending_batch_intent(sample_pending_record(
        PendingBatchIntentKind::Board,
        "first",
        Some(1),
        None,
    ));
    db.upsert_pending_batch_intent(sample_pending_record(
        PendingBatchIntentKind::Board,
        "second",
        Some(1),
        None,
    ));
    let pending = db.pending_batch_intents();
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].intent_id.as_deref(), Some("second"));
}

#[test]
fn overlapping_pending_blocks_only_shared_outpoints() {
    let board = sample_pending_record(PendingBatchIntentKind::Board, "board", Some(1), None);
    let recover_outpoint = PendingBatchOutpointRecord {
        txid: "bb".repeat(32),
        vout: 0,
    };
    assert!(!pending_batch_record_overlaps_outpoints(
        &board,
        &[],
        &[recover_outpoint],
    ));
    assert!(pending_batch_record_overlaps_outpoints(
        &board,
        &[PendingBatchOutpointRecord {
            txid: "aa".repeat(32),
            vout: 1,
        }],
        &[],
    ));
}

#[test]
fn promote_stranded_processing_intents_stamps_timed_out() {
    let db = JsonPersistenceDb::default();
    let mut record = sample_pending_record(PendingBatchIntentKind::Board, "board", Some(1), None);
    record.lifecycle_phase = PendingBatchIntentLifecyclePhase::Processing;
    db.upsert_pending_batch_intent(record);
    assert!(db.promote_stranded_processing_intents());
    assert_eq!(
        db.pending_batch_intents()[0].lifecycle_phase,
        PendingBatchIntentLifecyclePhase::TimedOut
    );
    assert!(!db.promote_stranded_processing_intents());
}

#[test]
fn remove_overlapping_pending_batch_intents_leaves_disjoint() {
    let db = JsonPersistenceDb::default();
    db.upsert_pending_batch_intent(sample_pending_record(
        PendingBatchIntentKind::Board,
        "board",
        Some(1),
        None,
    ));
    db.upsert_pending_batch_intent(sample_pending_record(
        PendingBatchIntentKind::Recover,
        "recover",
        None,
        Some(0),
    ));
    db.remove_pending_batch_intents_overlapping(
        &[PendingBatchOutpointRecord {
            txid: "aa".repeat(32),
            vout: 1,
        }],
        &[],
    );
    let pending = db.pending_batch_intents();
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].intent_id.as_deref(), Some("recover"));
}

#[test]
fn pending_exit_kind_deserializes_from_lowercase_strings() {
    let json = r#""collaborative""#;
    let kind: PendingExitKind = serde_json::from_str(json).expect("deserialize");
    assert_eq!(kind, PendingExitKind::Offboard);
}

#[test]
fn offboard_intent_kind_reads_legacy_collaborative_exit_and_writes_offboard() {
    let kind: PendingBatchIntentKind =
        serde_json::from_str(r#""collaborative_exit""#).expect("deserialize");
    assert_eq!(kind, PendingBatchIntentKind::Offboard);
    assert_eq!(
        serde_json::to_string(&kind).expect("serialize"),
        r#""offboard""#
    );
}

#[test]
fn offboard_deduction_kind_reads_legacy_collaborative_and_writes_offboard() {
    let kind: PendingExitKind = serde_json::from_str(r#""collaborative""#).expect("deserialize");
    assert_eq!(kind, PendingExitKind::Offboard);
    assert_eq!(
        serde_json::to_string(&kind).expect("serialize"),
        r#""offboard""#
    );
}

#[test]
fn offboard_kind_wire_value_deserializes() {
    let intent_kind: PendingBatchIntentKind =
        serde_json::from_str(r#""offboard""#).expect("intent kind");
    assert_eq!(intent_kind, PendingBatchIntentKind::Offboard);
    let deduction_kind: PendingExitKind =
        serde_json::from_str(r#""offboard""#).expect("deduction kind");
    assert_eq!(deduction_kind, PendingExitKind::Offboard);
}

#[test]
fn collaborative_deduction_record_serializes_as_offboard() {
    let json = r#"{
        "kind": "collaborative",
        "amount_sats": 50000,
        "started_at": 1,
        "baseline_offchain_spendable_sats": 500000
    }"#;
    let record: PendingExitDeductionRecord = serde_json::from_str(json).expect("deserialize");
    let stored = serde_json::to_value(&record).expect("serialize");
    assert_eq!(stored["kind"], "offboard");
    assert_eq!(stored["amount_sats"], 50_000);
    assert_eq!(stored["baseline_offchain_spendable_sats"], 500_000);
}

#[test]
fn legacy_offboard_snapshot_loads_and_next_export_writes_offboard() {
    let envelope = BitboardArkadePersistence::empty(OperatorIdentity {
        signer_pk_hex: "02abc".to_string(),
        network: network_label(Network::Signet),
    });
    let json = serde_json::to_string(&envelope).expect("serialize");
    let mut legacy: serde_json::Value = serde_json::from_str(&json).expect("parse envelope");
    legacy["wallet_db"]["pending_batch_intents"] = serde_json::json!([{
        "kind": "collaborative_exit",
        "intent_id": "legacy-exit",
        "onchain_outpoints": [],
        "vtxo_outpoints": [{ "txid": "bb".repeat(32), "vout": 0 }],
        "amount_sats": 12000,
        "registered_at": 2,
        "destination_address": "tb1qlegacy",
        "lifecycle_phase": "timed_out"
    }]);
    legacy["wallet_db"]["pending_exit_deductions"] = serde_json::json!([{
        "kind": "collaborative",
        "amount_sats": 12000,
        "started_at": 2,
        "baseline_offchain_spendable_sats": 500000,
        "retain_until_spendable_drops": true
    }]);
    let legacy_json = serde_json::to_string(&legacy).expect("legacy json");
    assert!(legacy_json.contains("collaborative_exit"));
    assert!(legacy_json.contains("\"collaborative\""));

    let parsed = BitboardArkadePersistence::parse_import(Some(&legacy_json));
    assert_eq!(
        parsed.wallet_db.pending_batch_intents[0].kind,
        PendingBatchIntentKind::Offboard
    );
    assert_eq!(
        parsed.wallet_db.pending_batch_intents[0]
            .intent_id
            .as_deref(),
        Some("legacy-exit")
    );
    assert_eq!(
        parsed.wallet_db.pending_batch_intents[0]
            .destination_address
            .as_deref(),
        Some("tb1qlegacy")
    );
    assert_eq!(
        parsed.wallet_db.pending_exit_deductions[0].kind,
        PendingExitKind::Offboard
    );
    assert_eq!(
        parsed.wallet_db.pending_exit_deductions[0].amount_sats,
        12_000
    );
    assert!(parsed.wallet_db.pending_exit_deductions[0].retain_until_spendable_drops);

    let autonomous_mode = parsed.autonomous_mode;
    let identity = parsed.operator_identity.clone().expect("identity");
    let mut exported = BitboardArkadePersistence::empty(identity);
    exported.wallet_db = parsed.wallet_db;
    exported.autonomous_mode = autonomous_mode;
    let exported_json = serde_json::to_string(&exported).expect("export");
    assert!(!exported_json.contains("collaborative"));

    let exported_value: serde_json::Value =
        serde_json::from_str(&exported_json).expect("parse export");
    assert_eq!(
        exported_value["wallet_db"]["pending_batch_intents"][0]["kind"],
        "offboard"
    );
    assert_eq!(
        exported_value["wallet_db"]["pending_exit_deductions"][0]["kind"],
        "offboard"
    );

    let reloaded = BitboardArkadePersistence::parse_import(Some(&exported_json));
    assert_eq!(
        reloaded.wallet_db.pending_batch_intents[0].kind,
        PendingBatchIntentKind::Offboard
    );
    assert_eq!(
        reloaded.wallet_db.pending_exit_deductions[0].kind,
        PendingExitKind::Offboard
    );
    assert_eq!(
        reloaded.wallet_db.pending_batch_intents[0]
            .intent_id
            .as_deref(),
        Some("legacy-exit")
    );
}

#[test]
fn collaborative_exit_deduction_missing_retain_flag_deserializes_as_false() {
    let json = r#"{
        "kind": "collaborative",
        "amount_sats": 50000,
        "started_at": 1,
        "baseline_offchain_spendable_sats": 500000
    }"#;
    let record: PendingExitDeductionRecord = serde_json::from_str(json).expect("deserialize");
    assert!(!record.retain_until_spendable_drops);
    assert_eq!(record.amount_sats, 50_000);
}

#[test]
fn upsert_pending_unilateral_replaces_same_outpoint() {
    let db = JsonPersistenceDb::default();
    let txid = "aa".repeat(32);

    db.upsert_pending_exit_deduction(PendingExitDeductionRecord {
        kind: PendingExitKind::Unilateral,
        vtxo_txid: Some(txid.clone()),
        vout: Some(0),
        amount_sats: 100_000,
        started_at: 1,
        baseline_offchain_spendable_sats: None,
        retain_until_spendable_drops: false,
    });
    db.upsert_pending_exit_deduction(PendingExitDeductionRecord {
        kind: PendingExitKind::Unilateral,
        vtxo_txid: Some(txid),
        vout: Some(0),
        amount_sats: 180_603,
        started_at: 2,
        baseline_offchain_spendable_sats: None,
        retain_until_spendable_drops: false,
    });

    let pending = db.pending_exit_deductions();
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].amount_sats, 180_603);
    assert_eq!(pending[0].started_at, 2);
}

#[test]
fn ensure_unilateral_exit_step_wait_preserves_started_at_for_same_step() {
    let db = JsonPersistenceDb::default();
    let step_txid = "bb".repeat(32);

    let first_started_at = db.ensure_unilateral_exit_step_wait(&step_txid, 2);
    let second_started_at = db.ensure_unilateral_exit_step_wait(&step_txid, 2);
    assert_eq!(first_started_at, second_started_at);

    let new_step_txid = "cc".repeat(32);
    let restarted_at = db.ensure_unilateral_exit_step_wait(&new_step_txid, 3);
    assert!(restarted_at >= first_started_at);

    db.clear_unilateral_exit_step_wait();
    assert!(db.unilateral_exit_step_wait().is_none());
}

fn operator_info_record(digest: &str) -> crate::cached_operator_info::CachedOperatorInfoRecord {
    crate::cached_operator_info::CachedOperatorInfoRecord {
        version: "1".to_string(),
        signer_pk_hex: "02abc".to_string(),
        forfeit_pk_hex: "02abc".to_string(),
        forfeit_address: "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx".to_string(),
        checkpoint_tapscript_hex: String::new(),
        network: network_label(Network::Signet),
        session_duration: 0,
        unilateral_exit_delay_consensus: 0,
        boarding_exit_delay_consensus: 0,
        utxo_min_amount_sats: None,
        utxo_max_amount_sats: None,
        vtxo_min_amount_sats: None,
        vtxo_max_amount_sats: None,
        dust_sats: 0,
        fees: None,
        scheduled_session: None,
        deprecated_signers: vec![],
        service_status: HashMap::new(),
        digest: digest.to_string(),
        max_tx_weight: 0,
        max_op_return_outputs: 0,
        new_parameters: Vec::new(),
    }
}

#[test]
fn persistence_round_trips_trust_fields() {
    let identity = OperatorIdentity {
        signer_pk_hex: "02abc".to_string(),
        network: network_label(Network::Signet),
    };
    let mut envelope = BitboardArkadePersistence::empty(identity);
    envelope.wallet_db.cached_operator_info = Some(operator_info_record("accepted-digest"));
    envelope.wallet_db.pending_operator_info = Some(operator_info_record("pending-digest"));

    let json = serde_json::to_string(&envelope).expect("serialize");
    assert!(
        !json.contains("operator_trust_pending"),
        "stored trust flag must not be written"
    );
    let parsed = BitboardArkadePersistence::parse_import(Some(&json));
    assert!(crate::operator_config_diff::stored_operator_trust_pending(
        parsed.wallet_db.cached_operator_info.as_ref(),
        parsed.wallet_db.pending_operator_info.as_ref(),
    ));
    assert_eq!(
        parsed
            .wallet_db
            .pending_operator_info
            .as_ref()
            .map(|info| info.digest.as_str()),
        Some("pending-digest")
    );
}

#[test]
fn persistence_legacy_operator_trust_flag_does_not_decide_pending() {
    let identity = OperatorIdentity {
        signer_pk_hex: "02abc".to_string(),
        network: network_label(Network::Signet),
    };
    let mut envelope = BitboardArkadePersistence::empty(identity);
    envelope.wallet_db.cached_operator_info = Some(operator_info_record("accepted-digest"));
    envelope.wallet_db.pending_operator_info = Some(operator_info_record("pending-digest"));
    let mut legacy = serde_json::to_value(&envelope).expect("serialize");
    legacy["wallet_db"]["operator_trust_pending"] = serde_json::json!(true);

    let parsed = BitboardArkadePersistence::parse_import(Some(&legacy.to_string()));
    assert!(crate::operator_config_diff::stored_operator_trust_pending(
        parsed.wallet_db.cached_operator_info.as_ref(),
        parsed.wallet_db.pending_operator_info.as_ref(),
    ));

    legacy["wallet_db"]["pending_operator_info"] = serde_json::Value::Null;
    let flag_only = BitboardArkadePersistence::parse_import(Some(&legacy.to_string()));
    assert!(flag_only.wallet_db.pending_operator_info.is_none());
    assert!(!crate::operator_config_diff::stored_operator_trust_pending(
        flag_only.wallet_db.cached_operator_info.as_ref(),
        flag_only.wallet_db.pending_operator_info.as_ref(),
    ));
}

#[test]
fn persistence_v3_production_import_defaults_current_fields() {
    let owner_pk = "aa".repeat(32);
    let secret_hex = "11".repeat(32);
    let v3_json = format!(
        r#"{{
            "version":{version},
            "engine":"ark-rs",
            "ark_sdk_version":"0.9.3",
            "operator_identity":{{"signer_pk_hex":"02abc","network":"signet"}},
            "wallet_db":{{
                "boarding_outputs":[{{
                    "owner_pk_hex":"{owner_pk}",
                    "exit_delay_consensus":144,
                    "address":"tb1qboard"
                }}],
                "secret_keys_by_owner_pk_hex":{{"{owner_pk}":"{secret_hex}"}},
                "offchain_next_derivation_index":2
            }},
            "swap_storage":{{}}
        }}"#,
        version = MIN_SUPPORTED_ARKADE_PERSISTENCE_IMPORT_VERSION,
        owner_pk = owner_pk,
        secret_hex = secret_hex,
    );

    let parsed = BitboardArkadePersistence::parse_import(Some(&v3_json));
    assert_eq!(
        parsed
            .operator_identity
            .as_ref()
            .map(|identity| identity.signer_pk_hex.as_str()),
        Some("02abc")
    );
    assert_eq!(parsed.wallet_db.offchain_next_derivation_index, 2);
    assert_eq!(parsed.wallet_db.boarding_outputs.len(), 1);
    assert_eq!(
        parsed.wallet_db.secret_keys_by_owner_pk_hex.get(&owner_pk),
        Some(&secret_hex)
    );
    assert!(parsed.wallet_db.pending_operator_info.is_none());
    assert!(parsed.wallet_db.pending_batch_intents.is_empty());
    assert!(parsed.wallet_db.unilateral_exit_frontend.is_none());
    assert!(parsed.wallet_db.offchain_vtxo_snapshot.is_none());
    assert!(parsed.wallet_db.host_tx_observations.is_empty());
    assert!(parsed.wallet_db.vtxo_exit_records.is_empty());
    assert!(!parsed.autonomous_mode);
}

#[test]
fn persistence_leftover_branch_versions_import_without_wiping() {
    for version in [4_u32, 5, 6, 7, 8] {
        let json = format!(
            r#"{{"version":{version},"engine":"ark-rs","ark_sdk_version":"0.9.3","operator_identity":{{"signer_pk_hex":"02abc","network":"signet"}},"wallet_db":{{"boarding_outputs":[],"secret_keys_by_owner_pk_hex":{{}}}},"swap_storage":{{}}}}"#
        );
        let parsed = BitboardArkadePersistence::parse_import(Some(&json));
        assert_eq!(
            parsed
                .operator_identity
                .as_ref()
                .map(|identity| identity.signer_pk_hex.as_str()),
            Some("02abc"),
            "version {version} must not wipe identity"
        );
        assert!(parsed.wallet_db.unilateral_exit_frontend.is_none());
        assert!(parsed.wallet_db.host_tx_observations.is_empty());
        assert!(parsed.wallet_db.vtxo_exit_records.is_empty());
        assert!(!parsed.autonomous_mode);
    }
}

#[test]
fn persistence_v9_blob_loads_empty_vtxo_exit_records() {
    let json = r#"{
        "version":9,
        "engine":"ark-rs",
        "ark_sdk_version":"0.9.3",
        "operator_identity":{"signer_pk_hex":"02abc","network":"signet"},
        "wallet_db":{"boarding_outputs":[],"secret_keys_by_owner_pk_hex":{}},
        "swap_storage":{}
    }"#;
    let parsed = BitboardArkadePersistence::parse_import(Some(json));
    assert!(parsed.wallet_db.vtxo_exit_records.is_empty());
    assert!(parsed.wallet_db.host_tx_observations.is_empty());
}

#[test]
fn persistence_v10_round_trips_vtxo_exit_records() {
    let identity = OperatorIdentity {
        signer_pk_hex: "02abc".to_string(),
        network: network_label(Network::Signet),
    };
    let mut envelope = BitboardArkadePersistence::empty(identity);
    envelope.wallet_db.vtxo_exit_records.insert(
        vtxo_exit_record_key(&"aa".repeat(32), 1),
        VtxoExitRecord {
            phase: VtxoExitPhase::HostConfirmed,
            tagged_at: 1_700_000_000,
            host_txid: "aa".repeat(32),
            amount_sats: 50_000,
        },
    );

    let json = serde_json::to_string(&envelope).expect("serialize");
    assert!(json.contains("\"version\":12"));
    let parsed = BitboardArkadePersistence::parse_import(Some(&json));
    let row = parsed
        .wallet_db
        .vtxo_exit_records
        .get(&vtxo_exit_record_key(&"aa".repeat(32), 1))
        .expect("record");
    assert_eq!(row.phase, VtxoExitPhase::HostConfirmed);
    assert_eq!(row.tagged_at, 1_700_000_000);
    assert_eq!(row.amount_sats, 50_000);
}

#[test]
fn persistence_v11_round_trips_funding_lost() {
    let identity = OperatorIdentity {
        signer_pk_hex: "02abc".to_string(),
        network: network_label(Network::Signet),
    };
    let mut envelope = BitboardArkadePersistence::empty(identity);
    envelope.wallet_db.vtxo_exit_records.insert(
        vtxo_exit_record_key(&"bb".repeat(32), 0),
        VtxoExitRecord {
            phase: VtxoExitPhase::FundingLost,
            tagged_at: 1_700_000_001,
            host_txid: "bb".repeat(32),
            amount_sats: 25_000,
        },
    );

    let json = serde_json::to_string(&envelope).expect("serialize");
    assert!(json.contains("\"version\":12"));
    assert!(json.contains("funding_lost"));
    let parsed = BitboardArkadePersistence::parse_import(Some(&json));
    let row = parsed
        .wallet_db
        .vtxo_exit_records
        .get(&vtxo_exit_record_key(&"bb".repeat(32), 0))
        .expect("record");
    assert_eq!(row.phase, VtxoExitPhase::FundingLost);
    assert_eq!(row.amount_sats, 25_000);
}

#[test]
fn parse_import_accepts_versions_3_through_12() {
    for version in 3_u32..=12 {
        let json = format!(
            r#"{{"version":{version},"engine":"ark-rs","ark_sdk_version":"0.9.3","operator_identity":{{"signer_pk_hex":"02abc","network":"signet"}},"wallet_db":{{"boarding_outputs":[],"secret_keys_by_owner_pk_hex":{{}}}},"swap_storage":{{}}}}"#
        );
        let parsed = BitboardArkadePersistence::parse_import(Some(&json));
        assert_eq!(
            parsed
                .operator_identity
                .as_ref()
                .map(|identity| identity.signer_pk_hex.as_str()),
            Some("02abc"),
            "version {version} must import"
        );
    }
}

#[test]
fn parse_import_v11_materials_by_leaf_tx_alias() {
    let host_txid = "aa".repeat(32);
    let json = format!(
        r#"{{
            "version":11,
            "engine":"ark-rs",
            "ark_sdk_version":"0.9.3",
            "operator_identity":{{"signer_pk_hex":"02abc","network":"signet"}},
            "wallet_db":{{
                "boarding_outputs":[],
                "secret_keys_by_owner_pk_hex":{{}},
                "offchain_vtxo_snapshot":{{
                    "synced_at":1,
                    "dust_sats":330,
                    "virtual_tx_outpoints":[],
                    "unilateral_exit_materials_by_leaf_tx":{{
                        "{host_txid}":{{
                            "cached_at":7,
                            "chain_json":"{{}}",
                            "virtual_psbts":[]
                        }}
                    }}
                }}
            }},
            "swap_storage":{{}}
        }}"#
    );
    let parsed = BitboardArkadePersistence::parse_import(Some(&json));
    let snapshot = parsed.wallet_db.offchain_vtxo_snapshot.expect("snapshot");
    let materials = snapshot
        .unilateral_exit_materials_by_host_tx
        .get(&host_txid)
        .expect("materials from v11 leaf_tx key");
    assert_eq!(materials.cached_at, 7);
}

#[test]
fn parse_import_ignores_leftover_unilateral_exit_watches() {
    let vtxo_txid = "aa".repeat(32);
    let json = format!(
        r#"{{
            "version":10,
            "engine":"ark-rs",
            "ark_sdk_version":"0.9.3",
            "operator_identity":{{"signer_pk_hex":"02abc","network":"signet"}},
            "wallet_db":{{
                "boarding_outputs":[],
                "secret_keys_by_owner_pk_hex":{{}},
                "unilateral_exit_watches":[{{
                    "vtxo_txid":"{vtxo_txid}",
                    "vout":0,
                    "amount_sats":25000,
                    "registered_at":1,
                    "branch_txids":[]
                }}]
            }},
            "swap_storage":{{}}
        }}"#
    );
    let parsed = BitboardArkadePersistence::parse_import(Some(&json));
    assert_eq!(
        parsed
            .operator_identity
            .as_ref()
            .map(|identity| identity.signer_pk_hex.as_str()),
        Some("02abc")
    );
    assert!(
        parsed.wallet_db.vtxo_exit_records.is_empty(),
        "leftover watches must not heal into vtxo_exit_records"
    );
}

#[test]
fn funding_lost_is_not_pipeline_and_is_start_list_excluded() {
    assert!(!VtxoExitPhase::FundingLost.is_pipeline());
    assert!(VtxoExitPhase::FundingLost.is_start_list_excluded());
    assert!(VtxoExitPhase::FundingLost.is_terminal());
    assert!(!VtxoExitPhase::FundingLost.is_pre_unroll());
    assert!(VtxoExitPhase::CompleteReady.is_pipeline());
    assert!(!VtxoExitPhase::Exited.is_pipeline());
}

#[test]
fn funding_lost_locks_collaborative_spend() {
    assert!(VtxoExitPhase::FundingLost.locks_collaborative_spend());
    assert!(VtxoExitPhase::Tagged.locks_collaborative_spend());
    assert!(!VtxoExitPhase::Exited.locks_collaborative_spend());
}

#[test]
fn persistence_v8_blob_loads_empty_host_tx_observations() {
    let json = r#"{
        "version":8,
        "engine":"ark-rs",
        "ark_sdk_version":"0.9.3",
        "operator_identity":{"signer_pk_hex":"02abc","network":"signet"},
        "wallet_db":{"boarding_outputs":[],"secret_keys_by_owner_pk_hex":{}},
        "swap_storage":{}
    }"#;
    let parsed = BitboardArkadePersistence::parse_import(Some(json));
    assert!(parsed.wallet_db.host_tx_observations.is_empty());
    assert_eq!(
        parsed
            .operator_identity
            .as_ref()
            .map(|identity| identity.signer_pk_hex.as_str()),
        Some("02abc")
    );
}

#[test]
fn host_tx_observation_round_trips_in_envelope() {
    let identity = OperatorIdentity {
        signer_pk_hex: "02abc".to_string(),
        network: network_label(Network::Signet),
    };
    let mut envelope = BitboardArkadePersistence::empty(identity);
    envelope.wallet_db.host_tx_observations.insert(
        "aa".repeat(32),
        HostTxObservationRecord {
            registered_at: 1_700_000_000,
            relayed: true,
            confirmations: 6,
            never_seen_probes: 0,
            last_probed_at: 1_700_000_100,
        },
    );

    let json = serde_json::to_string(&envelope).expect("serialize");
    let parsed = BitboardArkadePersistence::parse_import(Some(&json));
    let row = parsed
        .wallet_db
        .host_tx_observations
        .get(&"aa".repeat(32))
        .expect("observation");
    assert_eq!(row.registered_at, 1_700_000_000);
    assert!(row.relayed);
    assert_eq!(row.confirmations, 6);
    assert_eq!(row.never_seen_probes, 0);
    assert_eq!(row.last_probed_at, 1_700_000_100);
}

#[test]
fn persistence_round_trips_autonomous_mode_true() {
    let identity = OperatorIdentity {
        signer_pk_hex: "02abc".to_string(),
        network: network_label(Network::Signet),
    };
    let mut envelope = BitboardArkadePersistence::empty(identity);
    envelope.autonomous_mode = true;

    let json = serde_json::to_string(&envelope).expect("serialize");
    assert!(json.contains("\"autonomous_mode\":true"));
    let parsed = BitboardArkadePersistence::parse_import(Some(&json));
    assert!(parsed.autonomous_mode);
}

#[test]
fn persistence_empty_omits_false_autonomous_mode() {
    let identity = OperatorIdentity {
        signer_pk_hex: "02abc".to_string(),
        network: network_label(Network::Signet),
    };
    let envelope = BitboardArkadePersistence::empty(identity);
    let json = serde_json::to_string(&envelope).expect("serialize");
    assert!(!json.contains("autonomous_mode"));
}

#[test]
fn persistence_round_trips_unilateral_exit_frontend_bundle() {
    let identity = OperatorIdentity {
        signer_pk_hex: "02abc".to_string(),
        network: network_label(Network::Signet),
    };
    let leaf = UnilateralExitLeafOutpointRecord {
        txid: "aa".repeat(32),
        vout: 1,
    };
    let mut envelope = BitboardArkadePersistence::empty(identity);
    envelope.wallet_db.unilateral_exit_frontend = Some(UnilateralExitFrontendPersistence {
        job: UnilateralExitJobRecord {
            selected_leaf_outpoints: vec![leaf.clone()],
            current_step_relayed_since_unix: Some(1_700_000_010),
            job_started_at_unix: Some(1_700_000_000),
        },
        automation_prefs: UnilateralExitAutomationPrefsRecord {
            enabled: true,
            fee_preset_label: "High".to_string(),
            max_fee_rate_sat_per_vb: 20.0,
        },
        last_failure: Some(UnilateralExitFailureRecord {
            selected_leaf_outpoints: vec![leaf],
            job_started_at_unix: 1_700_000_000,
            detected_at_unix: 1_700_000_100,
            reason_code: "user_aborted".to_string(),
            detail_message: "User aborted".to_string(),
            vtxo_ids: vec!["vtxo-1".to_string()],
        }),
    });

    let json = serde_json::to_string(&envelope).expect("serialize");
    let parsed = BitboardArkadePersistence::parse_import(Some(&json));
    let bundle = parsed
        .wallet_db
        .unilateral_exit_frontend
        .expect("frontend bundle");
    assert_eq!(bundle.job.selected_leaf_outpoints.len(), 1);
    assert_eq!(
        bundle.job.current_step_relayed_since_unix,
        Some(1_700_000_010)
    );
    assert_eq!(bundle.job.job_started_at_unix, Some(1_700_000_000));
    assert!(bundle.automation_prefs.enabled);
    assert_eq!(bundle.automation_prefs.fee_preset_label, "High");
    assert_eq!(bundle.automation_prefs.max_fee_rate_sat_per_vb, 20.0);
    let failure = bundle.last_failure.expect("failure");
    assert_eq!(failure.reason_code, "user_aborted");
    assert_eq!(failure.vtxo_ids, vec!["vtxo-1".to_string()]);
}

#[test]
fn unilateral_exit_frontend_setters_create_bundle_from_none() {
    let db = JsonPersistenceDb::default();
    assert!(db.unilateral_exit_frontend().is_none());

    db.set_unilateral_exit_job(UnilateralExitJobRecord::empty());
    let bundle = db.unilateral_exit_frontend().expect("created");
    assert!(bundle.job.selected_leaf_outpoints.is_empty());
    assert!(!bundle.automation_prefs.enabled);
    assert!(bundle.last_failure.is_none());

    db.set_unilateral_exit_automation_prefs(UnilateralExitAutomationPrefsRecord {
        enabled: true,
        fee_preset_label: "Low".to_string(),
        max_fee_rate_sat_per_vb: 1.0,
    });
    db.set_unilateral_exit_failure(None);
    let bundle = db.unilateral_exit_frontend().expect("still present");
    assert!(bundle.automation_prefs.enabled);
    assert_eq!(bundle.automation_prefs.fee_preset_label, "Low");
    assert!(bundle.last_failure.is_none());
}

#[test]
fn empty_unilateral_exit_job_is_some_bundle_not_none() {
    let db = JsonPersistenceDb::default();
    db.set_unilateral_exit_frontend(UnilateralExitFrontendPersistence::default());
    let bundle = db.unilateral_exit_frontend().expect("written");
    assert!(bundle.job.selected_leaf_outpoints.is_empty());
}

#[test]
fn upsert_pending_collaborative_replaces_existing_collaborative_record() {
    let db = JsonPersistenceDb::default();

    db.upsert_pending_exit_deduction(PendingExitDeductionRecord {
        kind: PendingExitKind::Offboard,
        vtxo_txid: None,
        vout: None,
        amount_sats: 50_000,
        started_at: 1,
        baseline_offchain_spendable_sats: Some(200_000),
        retain_until_spendable_drops: false,
    });
    db.upsert_pending_exit_deduction(PendingExitDeductionRecord {
        kind: PendingExitKind::Offboard,
        vtxo_txid: None,
        vout: None,
        amount_sats: 100_000,
        started_at: 2,
        baseline_offchain_spendable_sats: Some(180_000),
        retain_until_spendable_drops: false,
    });

    let pending = db.pending_exit_deductions();
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].amount_sats, 100_000);
    assert_eq!(pending[0].baseline_offchain_spendable_sats, Some(180_000));
}

const PUBLISHED_V3_KITCHEN_SINK_JSON: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/fixtures/v0_3_3/published_kitchen_sink.json"
));

const V3_SPENDABLE_TXID: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const V3_UNROLLED_TXID: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const V3_SPENT_TXID: &str = "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const V3_PENDING_LIVE_TXID: &str =
    "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";
const V3_OWNER_PK_HEX: &str = "1111111111111111111111111111111111111111111111111111111111111111";
const V3_SECRET_HEX: &str = "2222222222222222222222222222222222222222222222222222222222222222";
const V3_SIGNER_PK_HEX: &str = "3333333333333333333333333333333333333333333333333333333333333333";

/// Published 0.3.3 write schema is git `b6bc57f` (`BITBOARD_ARKADE_PERSISTENCE_VERSION = 3`).
#[test]
fn published_v3_kitchen_sink_imports_heals_and_reexports_v12() {
    let mut parsed = BitboardArkadePersistence::parse_import(Some(PUBLISHED_V3_KITCHEN_SINK_JSON));
    let identity = parsed
        .operator_identity
        .clone()
        .expect("v3 identity must not be wiped on parse failure");
    assert_eq!(identity.signer_pk_hex, V3_SIGNER_PK_HEX);
    assert_eq!(identity.network, "signet");
    assert_eq!(parsed.wallet_db.offchain_next_derivation_index, 7);
    assert_eq!(parsed.wallet_db.boarding_outputs.len(), 1);
    assert_eq!(
        parsed.wallet_db.boarding_outputs[0].owner_pk_hex,
        V3_OWNER_PK_HEX
    );
    assert_eq!(
        parsed
            .wallet_db
            .secret_keys_by_owner_pk_hex
            .get(V3_OWNER_PK_HEX),
        Some(&V3_SECRET_HEX.to_string())
    );
    let snapshot = parsed
        .wallet_db
        .offchain_vtxo_snapshot
        .as_ref()
        .expect("v3 snapshot must survive parse");
    assert_eq!(snapshot.virtual_tx_outpoints.len(), 3);
    assert!(snapshot.unilateral_exit_materials_by_host_tx.is_empty());
    assert_eq!(parsed.wallet_db.pending_exit_deductions.len(), 4);
    assert!(parsed.wallet_db.vtxo_exit_records.is_empty());
    assert!(parsed.wallet_db.host_tx_observations.is_empty());
    assert!(parsed.wallet_db.unilateral_exit_frontend.is_none());
    assert!(!parsed.autonomous_mode);

    heal_vtxo_exit_records_from_legacy(
        parsed.wallet_db.offchain_vtxo_snapshot.as_ref(),
        &parsed.wallet_db.pending_exit_deductions,
        &mut parsed.wallet_db.vtxo_exit_records,
        1_700_000_500,
    );

    let unrolled = parsed
        .wallet_db
        .vtxo_exit_records
        .get(&vtxo_exit_record_key(V3_UNROLLED_TXID, 0))
        .expect("unrolled snapshot row heals to unrolled");
    assert_eq!(unrolled.phase, VtxoExitPhase::Unrolled);
    assert_eq!(unrolled.amount_sats, 25_000);
    let tagged = parsed
        .wallet_db
        .vtxo_exit_records
        .get(&vtxo_exit_record_key(V3_PENDING_LIVE_TXID, 0))
        .expect("unilateral pending on a live outpoint heals to tagged");
    assert_eq!(tagged.phase, VtxoExitPhase::Tagged);
    assert_eq!(tagged.amount_sats, 8_000);
    assert!(
        !parsed
            .wallet_db
            .vtxo_exit_records
            .contains_key(&vtxo_exit_record_key(V3_SPENDABLE_TXID, 0)),
        "spendable VTXO without pending must not gain an exit record"
    );
    assert!(
        !parsed
            .wallet_db
            .vtxo_exit_records
            .contains_key(&vtxo_exit_record_key(V3_SPENT_TXID, 0)),
        "spent VTXO must not heal from leftover unilateral pending"
    );
    assert_eq!(parsed.wallet_db.vtxo_exit_records.len(), 2);

    let mut envelope = BitboardArkadePersistence::empty(identity);
    envelope.wallet_db = parsed.wallet_db.clone();
    envelope.autonomous_mode = parsed.autonomous_mode;
    let exported = serde_json::to_value(&envelope).expect("re-export");
    assert_eq!(
        exported["version"], BITBOARD_ARKADE_PERSISTENCE_VERSION,
        "re-export must stamp the current envelope version"
    );
    assert!(exported.get("swap_storage").is_none());
    assert!(exported.get("_legacy_ignored").is_none());
    assert!(
        exported
            .get("autonomous_mode")
            .is_none_or(|value| value == false)
    );

    let snapshot = envelope
        .wallet_db
        .offchain_vtxo_snapshot
        .as_ref()
        .expect("snapshot after re-export");
    assert_eq!(snapshot.virtual_tx_outpoints.len(), 3);
    assert_eq!(snapshot.virtual_tx_outpoints[0].txid, V3_SPENDABLE_TXID);
    assert!(!snapshot.virtual_tx_outpoints[0].is_unrolled);
    assert!(!snapshot.virtual_tx_outpoints[0].is_spent);
    assert_eq!(snapshot.virtual_tx_outpoints[1].txid, V3_UNROLLED_TXID);
    assert!(snapshot.virtual_tx_outpoints[1].is_unrolled);
    assert!(!snapshot.virtual_tx_outpoints[1].is_spent);
    assert_eq!(snapshot.virtual_tx_outpoints[2].txid, V3_SPENT_TXID);
    assert!(snapshot.virtual_tx_outpoints[2].is_spent);
    assert!(snapshot.unilateral_exit_materials_by_host_tx.is_empty());
    assert_eq!(envelope.wallet_db.offchain_next_derivation_index, 7);
    assert_eq!(
        envelope
            .wallet_db
            .secret_keys_by_owner_pk_hex
            .get(V3_OWNER_PK_HEX),
        Some(&V3_SECRET_HEX.to_string())
    );
    assert!(envelope.wallet_db.host_tx_observations.is_empty());
    assert!(envelope.wallet_db.unilateral_exit_frontend.is_none());
    assert!(!envelope.autonomous_mode);
}

fn boarding_output_for(server_hex: &str, owner_hex: &str) -> BoardingOutput {
    let secp = Secp256k1::new();
    BoardingOutput::new(
        &secp,
        xonly(server_hex),
        xonly(owner_hex),
        Sequence::from_consensus(144),
        Network::Signet,
    )
    .expect("boarding output")
}

#[test]
fn boarding_snapshot_keeps_only_the_current_signer() {
    let current = boarding_output_for(PK_CURRENT, PK_UNKNOWN);
    let deprecated = boarding_output_for(PK_DEPRECATED, PK_UNKNOWN);
    let db = JsonPersistenceDb::default();
    db.set_load_context(Network::Signet, xonly(PK_CURRENT));
    let owner_secret = SecretKey::from_slice(&[2u8; 32]).expect("secret");
    db.save_boarding_output(owner_secret, current.clone())
        .expect("save current");
    db.save_boarding_output(owner_secret, deprecated)
        .expect("ignore other signer");

    assert_eq!(db.snapshot().boarding_outputs.len(), 1);
    let loaded = db.load_boarding_outputs().expect("load current signer");
    assert_eq!(loaded.len(), 1);
    assert_eq!(loaded[0].address(), current.address());
}

#[test]
fn boarding_row_for_another_signer_is_dropped_on_load() {
    let current = boarding_output_for(PK_CURRENT, PK_UNKNOWN);
    let deprecated = boarding_output_for(PK_DEPRECATED, PK_UNKNOWN);
    let db = JsonPersistenceDb::default();
    db.set_load_context(Network::Signet, xonly(PK_CURRENT));
    let owner_secret = SecretKey::from_slice(&[2u8; 32]).expect("secret");
    db.save_boarding_output(owner_secret, current.clone())
        .expect("save current");
    let mut snapshot = db.snapshot();
    snapshot.boarding_outputs.push(BoardingOutputSnapshot {
        owner_pk_hex: deprecated.owner_pk().to_string(),
        exit_delay_consensus: deprecated.exit_delay().to_consensus_u32(),
        address: deprecated.address().to_string(),
    });
    let db = JsonPersistenceDb::from_snapshot(snapshot);
    db.set_load_context(Network::Signet, xonly(PK_CURRENT));

    let loaded = db.load_boarding_outputs().expect("session still loads");
    assert_eq!(loaded.len(), 1);
    assert_eq!(loaded[0].address(), current.address());
    assert_eq!(db.snapshot().boarding_outputs.len(), 1);
    assert_eq!(
        db.snapshot().boarding_outputs[0].address,
        current.address().to_string()
    );
}
