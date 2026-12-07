use std::str::FromStr;

use ark_core::server::Info;
use bitcoin::key::Secp256k1;
use bitcoin::secp256k1::{PublicKey, SecretKey};
use bitcoin::{Address, Amount, Network, ScriptBuf, Sequence};

use crate::cached_operator_info::CachedOperatorInfoRecord;
use crate::network::NetworkMode;
use crate::persistence::{
    ARK_RS_ENGINE, ARK_RS_SDK_VERSION, BITBOARD_ARKADE_PERSISTENCE_VERSION,
    BitboardArkadePersistence, WalletDbSnapshot, operator_identity_for_connected_signer,
};
use crate::session::{ArkadeSession, OpenArkadeSessionParams};

const MNEMONIC: &str =
    "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const SIGNER_PK_HEX: &str = "0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798";
/// Nothing listens here, so every operator and Esplora call fails fast.
pub(crate) const UNREACHABLE_URL: &str = "http://127.0.0.1:1";

fn signer_public_key() -> PublicKey {
    PublicKey::from_str(SIGNER_PK_HEX).expect("signer key")
}

fn signet_forfeit_address() -> Address {
    let secp = Secp256k1::new();
    let secret = SecretKey::from_slice(&[2u8; 32]).expect("forfeit key");
    let (xonly, _parity) = secret.x_only_public_key(&secp);
    Address::p2tr(&secp, xonly, None, Network::Signet)
}

pub(crate) fn offline_server_info(digest: &str) -> Info {
    Info {
        version: "1".into(),
        signer_pk: signer_public_key(),
        forfeit_pk: signer_public_key(),
        forfeit_address: signet_forfeit_address(),
        checkpoint_tapscript: ScriptBuf::from_hex("51").expect("checkpoint"),
        network: Network::Signet,
        session_duration: 0,
        unilateral_exit_delay: Sequence::from_consensus(144),
        boarding_exit_delay: Sequence::from_consensus(144),
        utxo_min_amount: None,
        utxo_max_amount: None,
        vtxo_min_amount: None,
        vtxo_max_amount: None,
        dust: Amount::from_sat(330),
        fees: None,
        scheduled_session: None,
        deprecated_signers: Vec::new(),
        service_status: std::collections::HashMap::new(),
        digest: digest.to_string(),
        max_tx_weight: 0,
        max_op_return_outputs: 0,
    }
}

pub(crate) fn operator_info_record(digest: &str) -> CachedOperatorInfoRecord {
    CachedOperatorInfoRecord::from_server_info(&offline_server_info(digest), None)
}

/// Opens from cached operator info in autonomous mode, so open itself makes no network call.
pub(crate) async fn open_offline_autonomous_session(wallet_db: WalletDbSnapshot) -> ArkadeSession {
    let signer = signer_public_key().x_only_public_key().0;
    let envelope = BitboardArkadePersistence {
        version: BITBOARD_ARKADE_PERSISTENCE_VERSION,
        engine: ARK_RS_ENGINE.to_string(),
        ark_sdk_version: ARK_RS_SDK_VERSION.to_string(),
        operator_identity: operator_identity_for_connected_signer(signer, Network::Signet),
        wallet_db,
        autonomous_mode: true,
    };
    let persistence_json = serde_json::to_string(&envelope).expect("persistence json");
    let (session, _migration_hint) = ArkadeSession::open(OpenArkadeSessionParams {
        mnemonic_words: MNEMONIC,
        network_mode: NetworkMode::Signet,
        arkade_server_url: UNREACHABLE_URL.to_string(),
        delegator_url: String::new(),
        esplora_url: UNREACHABLE_URL.to_string(),
        sdk_persistence_json: Some(&persistence_json),
        bumper_changeset_json: None,
        bumper_full_scan_done: false,
    })
    .await
    .expect("offline session");
    session
}
