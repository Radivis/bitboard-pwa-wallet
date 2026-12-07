use std::collections::{BTreeMap, HashMap, HashSet};

use crate::api_types::{OperatorConfigDiffEntryDto, OperatorInfoFieldDto, OperatorInfoViewDto};
use crate::cached_operator_info::{
    CachedDeprecatedSignerRecord, CachedFeeInfoRecord, CachedOperatorInfoRecord,
    CachedScheduledSessionRecord, NewParameter,
};
use serde::Serialize;

fn option_to_json_text<T: Serialize>(value: &Option<T>) -> String {
    match value {
        Some(inner) => serde_json::to_string(inner).unwrap_or_else(|_| "—".to_string()),
        None => "—".to_string(),
    }
}

fn display_field(field_key: &str, field_label: &str, value: String) -> OperatorInfoFieldDto {
    OperatorInfoFieldDto {
        field_key: field_key.to_string(),
        field_label: field_label.to_string(),
        value,
    }
}

fn option_u64_text(value: Option<u64>) -> String {
    value
        .map(|amount| amount.to_string())
        .unwrap_or_else(|| "—".to_string())
}

fn json_text<T: Serialize>(value: &T, fallback: &str) -> String {
    serde_json::to_string(value).unwrap_or_else(|_| fallback.to_string())
}

/// `HashMap` JSON key order is not stable. Sort keys so equal status maps compare equal.
fn service_status_text(value: &HashMap<String, String>) -> String {
    let sorted: BTreeMap<&str, &str> = value
        .iter()
        .map(|(key, status)| (key.as_str(), status.as_str()))
        .collect();
    serde_json::to_string(&sorted).unwrap_or_else(|_| "{}".to_string())
}

/// Every display field of one cached operator record, in stable order.
pub fn operator_info_fields(record: &CachedOperatorInfoRecord) -> Vec<OperatorInfoFieldDto> {
    let mut fields = vec![
        display_field("digest", "Config digest", record.digest.clone()),
        display_field("version", "Server version", record.version.clone()),
        display_field(
            "signer_pk_hex",
            "Operator signer",
            record.signer_pk_hex.clone(),
        ),
        display_field(
            "forfeit_pk_hex",
            "Forfeit key",
            record.forfeit_pk_hex.clone(),
        ),
        display_field(
            "forfeit_address",
            "Forfeit address",
            record.forfeit_address.clone(),
        ),
        display_field(
            "checkpoint_tapscript_hex",
            "Checkpoint tapscript",
            record.checkpoint_tapscript_hex.clone(),
        ),
        display_field("network", "Network", record.network.clone()),
        display_field(
            "session_duration",
            "Session duration (seconds)",
            record.session_duration.to_string(),
        ),
        display_field(
            "unilateral_exit_delay_consensus",
            "Unilateral exit delay (blocks)",
            record.unilateral_exit_delay_consensus.to_string(),
        ),
        display_field(
            "boarding_exit_delay_consensus",
            "Boarding exit delay (blocks)",
            record.boarding_exit_delay_consensus.to_string(),
        ),
        display_field(
            "utxo_min_amount_sats",
            "UTXO min (sats)",
            option_u64_text(record.utxo_min_amount_sats),
        ),
        display_field(
            "utxo_max_amount_sats",
            "UTXO max (sats)",
            option_u64_text(record.utxo_max_amount_sats),
        ),
        display_field(
            "vtxo_min_amount_sats",
            "VTXO min (sats)",
            option_u64_text(record.vtxo_min_amount_sats),
        ),
        display_field(
            "vtxo_max_amount_sats",
            "VTXO max (sats)",
            option_u64_text(record.vtxo_max_amount_sats),
        ),
        display_field("dust_sats", "Dust (sats)", record.dust_sats.to_string()),
        display_field(
            "max_tx_weight",
            "Max transaction weight",
            record.max_tx_weight.to_string(),
        ),
        display_field(
            "max_op_return_outputs",
            "Max OP_RETURN outputs",
            record.max_op_return_outputs.to_string(),
        ),
        display_field("fees", "Fee schedule", fee_display_json(&record.fees)),
        display_field(
            "scheduled_session",
            "Operator batch schedule",
            scheduled_session_display_json(&record.scheduled_session),
        ),
        display_field(
            "deprecated_signers",
            "Deprecated signers",
            deprecated_signers_display_json(&record.deprecated_signers),
        ),
        display_field(
            "service_status",
            "Service status",
            service_status_text(&record.service_status),
        ),
    ];
    append_operator_new_parameters(&mut fields, record);
    fields
}

fn fee_display_json(fees: &Option<CachedFeeInfoRecord>) -> String {
    option_to_json_text(&fees.as_ref().map(fee_without_new_parameters))
}

fn fee_without_new_parameters(fees: &CachedFeeInfoRecord) -> CachedFeeInfoRecord {
    let mut copy = fees.clone();
    copy.new_parameters.clear();
    copy.intent_fee.new_parameters.clear();
    copy
}

fn scheduled_session_display_json(session: &Option<CachedScheduledSessionRecord>) -> String {
    let display = session.as_ref().map(|session| {
        let mut copy = session.clone();
        copy.new_parameters.clear();
        if let Some(fees) = copy.fees.as_mut() {
            *fees = fee_without_new_parameters(fees);
        }
        copy
    });
    option_to_json_text(&display)
}

fn deprecated_signers_display_json(signers: &[CachedDeprecatedSignerRecord]) -> String {
    let display = signers
        .iter()
        .map(|signer| {
            let mut copy = signer.clone();
            copy.new_parameters.clear();
            copy
        })
        .collect::<Vec<_>>();
    json_text(&display, "[]")
}

fn append_operator_new_parameters(
    fields: &mut Vec<OperatorInfoFieldDto>,
    record: &CachedOperatorInfoRecord,
) {
    append_new_parameters(fields, &[], &record.new_parameters);
    if let Some(fees) = &record.fees {
        append_fee_new_parameters(fields, &["fees"], fees);
    }
    if let Some(session) = &record.scheduled_session {
        append_new_parameters(fields, &["scheduledSession"], &session.new_parameters);
        if let Some(fees) = &session.fees {
            append_fee_new_parameters(fields, &["scheduledSession", "fees"], fees);
        }
    }
    for (index, signer) in record.deprecated_signers.iter().enumerate() {
        let signer_index = index.to_string();
        append_new_parameters(
            fields,
            &["deprecatedSigners", &signer_index],
            &signer.new_parameters,
        );
    }
}

fn append_fee_new_parameters(
    fields: &mut Vec<OperatorInfoFieldDto>,
    fees_path: &[&str],
    fees: &CachedFeeInfoRecord,
) {
    append_new_parameters(fields, fees_path, &fees.new_parameters);
    let intent_fee_path = [fees_path, &["intentFee"]].concat();
    append_new_parameters(fields, &intent_fee_path, &fees.intent_fee.new_parameters);
}

fn append_new_parameters(
    fields: &mut Vec<OperatorInfoFieldDto>,
    parent_path: &[&str],
    parameters: &[NewParameter],
) {
    for parameter in parameters {
        let path = [parent_path, &[parameter.name.as_str()]].concat();
        fields.push(display_field(
            &new_parameter_field_key(&path),
            &new_parameter_label(&path),
            parameter.value.clone(),
        ));
    }
}

const NEW_PARAMETER_FIELD_KEY_PREFIX: &str = "new_parameter:";
const NEW_PARAMETER_LABEL_PREFIX: &str = "New parameter: ";

/// Operator-chosen names may contain dots or match built-in keys. The JSON-encoded path keeps
/// every key distinct, so the diff cannot pair a built-in field with a new parameter.
fn new_parameter_field_key(path: &[&str]) -> String {
    let encoded_path = serde_json::to_string(path).unwrap_or_else(|_| path.join("."));
    format!("{NEW_PARAMETER_FIELD_KEY_PREFIX}{encoded_path}")
}

fn new_parameter_label(path: &[&str]) -> String {
    format!("{NEW_PARAMETER_LABEL_PREFIX}{}", path.join("."))
}

pub fn operator_info_view(
    accepted: Option<&CachedOperatorInfoRecord>,
    pending: Option<&CachedOperatorInfoRecord>,
) -> OperatorInfoViewDto {
    let pending_fields = if stored_operator_trust_pending(accepted, pending) {
        pending.map(operator_info_fields)
    } else {
        None
    };
    OperatorInfoViewDto {
        accepted_fields: accepted.map(operator_info_fields).unwrap_or_default(),
        pending_fields,
    }
}

pub fn operator_config_diff(
    accepted: &CachedOperatorInfoRecord,
    pending: &CachedOperatorInfoRecord,
) -> Vec<OperatorConfigDiffEntryDto> {
    let pending_fields = operator_info_fields(pending);
    let pending_value_by_key: HashMap<String, String> = pending_fields
        .iter()
        .map(|field| (field.field_key.clone(), field.value.clone()))
        .collect();
    let mut seen_keys = HashSet::<String>::new();
    let mut entries = Vec::new();

    for accepted_field in operator_info_fields(accepted) {
        let pending_value = pending_value_by_key
            .get(&accepted_field.field_key)
            .cloned()
            .unwrap_or_else(|| "—".to_string());
        seen_keys.insert(accepted_field.field_key.clone());
        if accepted_field.value == pending_value {
            continue;
        }
        entries.push(OperatorConfigDiffEntryDto {
            field_key: accepted_field.field_key,
            field_label: accepted_field.field_label,
            accepted_value: accepted_field.value,
            pending_value,
        });
    }

    for pending_field in pending_fields {
        if seen_keys.contains(&pending_field.field_key) {
            continue;
        }
        entries.push(OperatorConfigDiffEntryDto {
            field_key: pending_field.field_key,
            field_label: pending_field.field_label,
            accepted_value: "—".to_string(),
            pending_value: pending_field.value,
        });
    }

    entries
}

/// Trust is pending while both stored records exist and their digests differ.
pub fn stored_operator_trust_pending(
    accepted: Option<&CachedOperatorInfoRecord>,
    pending: Option<&CachedOperatorInfoRecord>,
) -> bool {
    match (accepted, pending) {
        (Some(accepted), Some(pending)) => accepted.digest != pending.digest,
        _ => false,
    }
}

/// True when the operator is back on the accepted digest, so the pending record needs no review.
pub fn pending_operator_info_superseded_by_live_digest(
    accepted: Option<&CachedOperatorInfoRecord>,
    pending: Option<&CachedOperatorInfoRecord>,
    live_digest: &str,
) -> bool {
    pending.is_some() && accepted.is_some_and(|accepted| accepted.digest == live_digest)
}

/// Returns true when operator sync must not persist snapshot / accepted cache.
pub fn should_block_sync_persist_for_operator_trust(
    accepted: Option<&CachedOperatorInfoRecord>,
    pending: Option<&CachedOperatorInfoRecord>,
    new_digest: &str,
) -> bool {
    if stored_operator_trust_pending(accepted, pending) {
        return true;
    }
    operator_digest_mismatch(accepted, new_digest)
}

/// Returns true when live server digest differs from the last accepted operator cache.
pub fn operator_digest_mismatch(
    accepted: Option<&CachedOperatorInfoRecord>,
    new_digest: &str,
) -> bool {
    accepted.is_some_and(|cached| cached.digest != new_digest)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cached_operator_info::{
        CachedFeeInfoRecord, CachedIntentFeeInfoRecord, CachedScheduledSessionRecord,
    };
    use bitcoin::secp256k1::PublicKey;
    use bitcoin::secp256k1::Secp256k1;
    use bitcoin::{Amount, Network, ScriptBuf, Sequence};
    use std::collections::HashMap;

    fn sample_cached(digest: &str, delay: u32) -> CachedOperatorInfoRecord {
        let secp = Secp256k1::new();
        let signer_sk = bitcoin::secp256k1::SecretKey::from_slice(&[0x11; 32]).unwrap();
        let forfeit_sk = bitcoin::secp256k1::SecretKey::from_slice(&[0x22; 32]).unwrap();
        let signer_pk = PublicKey::from_secret_key(&secp, &signer_sk);
        let forfeit_pk = PublicKey::from_secret_key(&secp, &forfeit_sk);
        let forfeit_address = bitcoin::Address::p2tr(
            &secp,
            bitcoin::key::XOnlyPublicKey::from_slice(&[0x44; 32]).unwrap(),
            None,
            Network::Signet,
        );
        CachedOperatorInfoRecord::from_server_info(
            &ark_core::server::Info {
                version: "test".to_string(),
                signer_pk,
                forfeit_pk,
                forfeit_address,
                checkpoint_tapscript: ScriptBuf::new(),
                network: Network::Signet,
                session_duration: 600,
                unilateral_exit_delay: Sequence::from_consensus(delay),
                boarding_exit_delay: Sequence::from_consensus(144),
                utxo_min_amount: None,
                utxo_max_amount: None,
                vtxo_min_amount: None,
                vtxo_max_amount: None,
                dust: Amount::from_sat(330),
                fees: None,
                scheduled_session: None,
                deprecated_signers: vec![],
                service_status: HashMap::new(),
                digest: digest.to_string(),
                max_tx_weight: 400_000,
                max_op_return_outputs: 1,
            },
            None,
        )
    }

    #[test]
    fn operator_config_diff_lists_changed_fields() {
        let accepted = sample_cached("digest-a", 144);
        let pending = sample_cached("digest-b", 288);
        let diff = operator_config_diff(&accepted, &pending);
        let keys: Vec<&str> = diff.iter().map(|entry| entry.field_key.as_str()).collect();
        assert!(keys.contains(&"digest"));
        assert!(keys.contains(&"unilateral_exit_delay_consensus"));
    }

    #[test]
    fn operator_config_diff_lists_fees_when_changed() {
        let accepted = sample_cached("digest-a", 144);
        let mut pending = accepted.clone();
        pending.fees = Some(CachedFeeInfoRecord {
            intent_fee: CachedIntentFeeInfoRecord {
                offchain_input: Some("1".to_string()),
                offchain_output: None,
                onchain_input: None,
                onchain_output: None,
                new_parameters: Vec::new(),
            },
            new_parameters: Vec::new(),
            tx_fee_rate: String::new(),
        });
        let diff = operator_config_diff(&accepted, &pending);
        let fees_entry = diff
            .iter()
            .find(|entry| entry.field_key == "fees")
            .expect("fees diff entry");
        assert_eq!(fees_entry.field_label, "Fee schedule");
        assert_eq!(fees_entry.accepted_value, "—");
        assert!(
            fees_entry
                .pending_value
                .contains("\"offchain_input\":\"1\"")
        );
    }

    #[test]
    fn operator_config_diff_lists_scheduled_session_when_changed() {
        let accepted = sample_cached("digest-a", 144);
        let mut pending = accepted.clone();
        pending.scheduled_session = Some(CachedScheduledSessionRecord {
            next_start_time: 1_700_000_000,
            next_end_time: 1_700_001_000,
            period: 3_600,
            duration: 1_000,
            fees: None,
            new_parameters: Vec::new(),
        });
        let diff = operator_config_diff(&accepted, &pending);
        let schedule_entry = diff
            .iter()
            .find(|entry| entry.field_key == "scheduled_session")
            .expect("scheduled_session diff entry");
        assert_eq!(schedule_entry.field_label, "Operator batch schedule");
        assert_eq!(schedule_entry.accepted_value, "—");
        assert!(schedule_entry.pending_value.contains("\"period\":3600"));
    }

    #[test]
    fn operator_config_diff_omits_unchanged_fees_and_scheduled_session() {
        let accepted = sample_cached("digest-a", 144);
        let mut pending = accepted.clone();
        pending.digest = "digest-b".to_string();
        pending.fees = Some(CachedFeeInfoRecord {
            intent_fee: CachedIntentFeeInfoRecord {
                offchain_input: None,
                offchain_output: None,
                onchain_input: None,
                onchain_output: None,
                new_parameters: Vec::new(),
            },
            tx_fee_rate: "1".to_string(),
            new_parameters: Vec::new(),
        });
        pending.scheduled_session = Some(CachedScheduledSessionRecord {
            next_start_time: 100,
            next_end_time: 200,
            period: 300,
            duration: 100,
            fees: None,
            new_parameters: Vec::new(),
        });
        let mut accepted_with_nested = accepted.clone();
        accepted_with_nested.fees = pending.fees.clone();
        accepted_with_nested.scheduled_session = pending.scheduled_session.clone();

        let diff = operator_config_diff(&accepted_with_nested, &pending);
        let keys: Vec<&str> = diff.iter().map(|entry| entry.field_key.as_str()).collect();
        assert!(keys.contains(&"digest"));
        assert!(!keys.contains(&"fees"));
        assert!(!keys.contains(&"scheduled_session"));
    }

    #[test]
    fn digest_mismatch_detection_without_prior_cache_is_false() {
        assert!(!operator_digest_mismatch(None, "any-digest"));
    }

    #[test]
    fn digest_mismatch_detection_with_different_digest_is_true() {
        let accepted = sample_cached("digest-a", 144);
        assert!(operator_digest_mismatch(Some(&accepted), "digest-b"));
        assert!(!operator_digest_mismatch(Some(&accepted), "digest-a"));
    }

    #[test]
    fn should_block_sync_persist_when_stored_digests_differ_even_if_live_digest_matches() {
        let accepted = sample_cached("digest-a", 144);
        let pending = sample_cached("digest-b", 288);
        assert!(should_block_sync_persist_for_operator_trust(
            Some(&accepted),
            Some(&pending),
            "digest-a"
        ));
        let same_digest = accepted.clone();
        assert!(!should_block_sync_persist_for_operator_trust(
            Some(&accepted),
            Some(&same_digest),
            "digest-a"
        ));
    }

    #[test]
    fn operator_info_view_lists_every_cached_field_and_pending_only_while_digests_differ() {
        let accepted = sample_cached("digest-a", 144);
        let mut pending = sample_cached("digest-b", 288);
        pending.session_duration = 900;
        let settled = operator_info_view(Some(&accepted), Some(&accepted));
        assert!(settled.pending_fields.is_none());
        let keys: Vec<&str> = settled
            .accepted_fields
            .iter()
            .map(|field| field.field_key.as_str())
            .collect();
        let expected_keys = [
            "digest",
            "version",
            "signer_pk_hex",
            "forfeit_pk_hex",
            "forfeit_address",
            "checkpoint_tapscript_hex",
            "network",
            "session_duration",
            "unilateral_exit_delay_consensus",
            "boarding_exit_delay_consensus",
            "utxo_min_amount_sats",
            "utxo_max_amount_sats",
            "vtxo_min_amount_sats",
            "vtxo_max_amount_sats",
            "dust_sats",
            "max_tx_weight",
            "max_op_return_outputs",
            "fees",
            "scheduled_session",
            "deprecated_signers",
            "service_status",
        ];
        assert_eq!(keys, expected_keys);
        let delay = settled
            .accepted_fields
            .iter()
            .find(|field| field.field_key == "unilateral_exit_delay_consensus")
            .expect("accepted delay");
        assert_eq!(delay.value, "144");

        let reviewing = operator_info_view(Some(&accepted), Some(&pending));
        let pending_fields = reviewing.pending_fields.expect("pending fields");
        assert_eq!(pending_fields.len(), expected_keys.len());
        let pending_delay = pending_fields
            .iter()
            .find(|field| field.field_key == "unilateral_exit_delay_consensus")
            .expect("pending delay");
        assert_eq!(pending_delay.value, "288");
        assert!(
            operator_info_view(None, Some(&pending))
                .accepted_fields
                .is_empty()
        );
    }

    #[test]
    fn service_status_diff_ignores_map_key_order() {
        let mut accepted = sample_cached("digest-a", 144);
        accepted.service_status = HashMap::from([
            ("zeta".to_string(), "1".to_string()),
            ("alpha".to_string(), "2".to_string()),
        ]);
        let mut pending = accepted.clone();
        pending.digest = "digest-b".to_string();
        pending.service_status = HashMap::from([
            ("alpha".to_string(), "2".to_string()),
            ("zeta".to_string(), "1".to_string()),
        ]);

        let status = operator_info_fields(&accepted)
            .into_iter()
            .find(|field| field.field_key == "service_status")
            .expect("service status");
        assert_eq!(status.value, r#"{"alpha":"2","zeta":"1"}"#);

        let diff = operator_config_diff(&accepted, &pending);
        assert!(!diff.iter().any(|entry| entry.field_key == "service_status"));

        pending
            .service_status
            .insert("alpha".to_string(), "9".to_string());
        let changed = operator_config_diff(&accepted, &pending);
        let status_change = changed
            .iter()
            .find(|entry| entry.field_key == "service_status")
            .expect("service status change");
        assert_eq!(status_change.accepted_value, r#"{"alpha":"2","zeta":"1"}"#);
        assert_eq!(status_change.pending_value, r#"{"alpha":"9","zeta":"1"}"#);
    }

    fn with_get_info_body(
        record: &CachedOperatorInfoRecord,
        get_info_body: serde_json::Value,
    ) -> CachedOperatorInfoRecord {
        let server_info = record.to_server_info().expect("server info");
        CachedOperatorInfoRecord::from_server_info(&server_info, Some(&get_info_body))
    }

    fn assert_unique_field_keys(fields: &[OperatorInfoFieldDto]) {
        let unique_keys: HashSet<&str> = fields
            .iter()
            .map(|field| field.field_key.as_str())
            .collect();
        assert_eq!(unique_keys.len(), fields.len(), "duplicate field key");
    }

    #[test]
    fn new_parameter_keys_never_reuse_built_in_field_keys() {
        let plain = sample_cached("digest-a", 144);
        let built_in_fields = operator_info_fields(&plain);
        let decoy_body = serde_json::Value::Object(
            built_in_fields
                .iter()
                .map(|field| (field.field_key.clone(), serde_json::json!(1)))
                .collect(),
        );

        let fields = operator_info_fields(&with_get_info_body(&plain, decoy_body));

        assert!(fields.len() > built_in_fields.len());
        assert_unique_field_keys(&fields);
    }

    #[test]
    fn dotted_top_level_new_parameter_does_not_match_a_nested_one() {
        let mut server_info = sample_cached("digest-a", 144)
            .to_server_info()
            .expect("server info");
        server_info.fees = Some(ark_core::server::FeeInfo {
            intent_fee: ark_core::server::IntentFeeInfo::default(),
            tx_fee_rate: "1".to_string(),
        });
        let get_info_body = serde_json::json!({
            "fees.futureFee": 1,
            "fees": {"intentFee": {}, "txFeeRate": "1", "futureFee": 2},
        });

        let record = CachedOperatorInfoRecord::from_server_info(&server_info, Some(&get_info_body));

        assert_unique_field_keys(&operator_info_fields(&record));
    }

    #[test]
    fn decoy_new_parameter_does_not_hide_a_built_in_change() {
        let decoy = |value: u32| serde_json::json!({ "unilateral_exit_delay_consensus": value });
        let plain_accepted = sample_cached("digest-a", 144);
        let decoy_accepted = with_get_info_body(&plain_accepted, decoy(10));
        let pending = with_get_info_body(&sample_cached("digest-b", 10), decoy(144));

        for accepted in [&plain_accepted, &decoy_accepted] {
            let entries = operator_config_diff(accepted, &pending);
            let delay_change = entries
                .iter()
                .find(|entry| entry.field_label == "Unilateral exit delay (blocks)")
                .expect("built-in exit delay change");
            assert_eq!(delay_change.accepted_value, "144");
            assert_eq!(delay_change.pending_value, "10");
        }
    }

    #[test]
    fn pending_operator_info_superseded_by_live_digest_only_when_live_matches_accepted() {
        let accepted = sample_cached("digest-a", 144);
        let pending = sample_cached("digest-b", 288);

        assert!(pending_operator_info_superseded_by_live_digest(
            Some(&accepted),
            Some(&pending),
            "digest-a"
        ));
        assert!(!pending_operator_info_superseded_by_live_digest(
            Some(&accepted),
            Some(&pending),
            "digest-b"
        ));
        assert!(!pending_operator_info_superseded_by_live_digest(
            Some(&accepted),
            Some(&pending),
            "digest-c"
        ));
        assert!(!pending_operator_info_superseded_by_live_digest(
            Some(&accepted),
            None,
            "digest-a"
        ));
        assert!(!pending_operator_info_superseded_by_live_digest(
            None,
            Some(&pending),
            "digest-b"
        ));
    }
}
