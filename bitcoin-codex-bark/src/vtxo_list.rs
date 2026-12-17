use std::collections::HashMap;

use bitcoin_ext::BlockHeight;
use serde::Serialize;

/// One local Bark VTXO, without the genesis chain.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ListedBarkVtxo {
    pub id: String,
    pub amount_sats: u64,
    pub expiry_height: BlockHeight,
    pub state: ListedBarkVtxoState,
    pub registered: bool,
    /// Unix seconds of the earliest movement that lists this VTXO as an output.
    pub created_at_unix_seconds: Option<i64>,
}

/// Bark's wallet-local VTXO state. Spent is a forfeit. Exited is a unilateral exit.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ListedBarkVtxoState {
    Spendable,
    Locked {
        holder: Option<ListedBarkVtxoLockHolder>,
    },
    Spent,
    Exited,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ListedBarkVtxoLockHolder {
    Action { id: String },
    Movement { id: String },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BarkVtxoLockHolderJson {
    kind: &'static str,
    id: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BarkVtxoRowJson {
    id: String,
    amount_sats: u64,
    expiry_height: BlockHeight,
    state: &'static str,
    lock_holder: Option<BarkVtxoLockHolderJson>,
    registered: bool,
    created_at_unix_seconds: Option<i64>,
}

#[cfg(test)]
pub fn listed_vtxos_to_json(vtxos: &[ListedBarkVtxo]) -> Result<String, String> {
    let rows = vtxos.iter().map(row_json).collect::<Vec<_>>();
    serde_json::to_string(&rows).map_err(|err| err.to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BarkVtxoListJson {
    tip_height: Option<BlockHeight>,
    vtxos: Vec<BarkVtxoRowJson>,
}

/// Rows plus the chain tip used to turn an expiry height into blocks remaining.
pub fn vtxo_list_response_json(
    tip_height: Option<BlockHeight>,
    vtxos: &[ListedBarkVtxo],
) -> Result<String, String> {
    let payload = BarkVtxoListJson {
        tip_height,
        vtxos: vtxos.iter().map(row_json).collect(),
    };
    serde_json::to_string(&payload).map_err(|err| err.to_string())
}

fn row_json(vtxo: &ListedBarkVtxo) -> BarkVtxoRowJson {
    let (state, lock_holder) = state_json(&vtxo.state);
    BarkVtxoRowJson {
        id: vtxo.id.clone(),
        amount_sats: vtxo.amount_sats,
        expiry_height: vtxo.expiry_height,
        state,
        lock_holder,
        registered: vtxo.registered,
        created_at_unix_seconds: vtxo.created_at_unix_seconds,
    }
}

/// Created time is the earliest movement that lists the VTXO as an output.
pub fn earliest_vtxo_created_at_unix_seconds<I, Ids, Id>(movements: I) -> HashMap<String, i64>
where
    I: IntoIterator<Item = (Ids, i64)>,
    Ids: IntoIterator<Item = Id>,
    Id: AsRef<str>,
{
    let mut created_at_by_vtxo_id = HashMap::new();
    for (output_vtxo_ids, created_at_unix_seconds) in movements {
        for vtxo_id in output_vtxo_ids {
            let vtxo_id = vtxo_id.as_ref().to_owned();
            created_at_by_vtxo_id
                .entry(vtxo_id)
                .and_modify(|existing: &mut i64| {
                    if created_at_unix_seconds < *existing {
                        *existing = created_at_unix_seconds;
                    }
                })
                .or_insert(created_at_unix_seconds);
        }
    }
    created_at_by_vtxo_id
}

fn state_json(state: &ListedBarkVtxoState) -> (&'static str, Option<BarkVtxoLockHolderJson>) {
    match state {
        ListedBarkVtxoState::Spendable => ("spendable", None),
        ListedBarkVtxoState::Spent => ("spent", None),
        ListedBarkVtxoState::Exited => ("exited", None),
        ListedBarkVtxoState::Locked { holder } => ("locked", holder.as_ref().map(holder_json)),
    }
}

fn holder_json(holder: &ListedBarkVtxoLockHolder) -> BarkVtxoLockHolderJson {
    match holder {
        ListedBarkVtxoLockHolder::Action { id } => BarkVtxoLockHolderJson {
            kind: "action",
            id: id.clone(),
        },
        ListedBarkVtxoLockHolder::Movement { id } => BarkVtxoLockHolderJson {
            kind: "movement",
            id: id.clone(),
        },
    }
}

#[cfg(target_arch = "wasm32")]
pub fn listed_bark_vtxo_from_wallet(vtxo: &bark::WalletVtxo) -> ListedBarkVtxo {
    ListedBarkVtxo {
        id: vtxo.id().to_string(),
        amount_sats: vtxo.amount().to_sat(),
        expiry_height: vtxo.expiry_height(),
        state: listed_state(&vtxo.state),
        registered: vtxo.registered,
        created_at_unix_seconds: None,
    }
}

#[cfg(target_arch = "wasm32")]
fn listed_state(state: &bark::vtxo::VtxoState) -> ListedBarkVtxoState {
    match state {
        bark::vtxo::VtxoState::Spendable => ListedBarkVtxoState::Spendable,
        bark::vtxo::VtxoState::Spent => ListedBarkVtxoState::Spent,
        bark::vtxo::VtxoState::Exited => ListedBarkVtxoState::Exited,
        bark::vtxo::VtxoState::Locked { holder } => ListedBarkVtxoState::Locked {
            holder: holder.as_ref().map(listed_holder),
        },
    }
}

#[cfg(target_arch = "wasm32")]
fn listed_holder(holder: &bark::vtxo::VtxoLockHolder) -> ListedBarkVtxoLockHolder {
    match holder {
        bark::vtxo::VtxoLockHolder::Action { id } => {
            ListedBarkVtxoLockHolder::Action { id: id.clone() }
        }
        bark::vtxo::VtxoLockHolder::Movement { id } => {
            ListedBarkVtxoLockHolder::Movement { id: id.to_string() }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{
        ListedBarkVtxo, ListedBarkVtxoLockHolder, ListedBarkVtxoState,
        earliest_vtxo_created_at_unix_seconds, listed_vtxos_to_json, vtxo_list_response_json,
    };

    #[test]
    fn vtxo_state_json_covers_each_bark_state() {
        let rows = [
            listed("spend:0", 1_000, 100, ListedBarkVtxoState::Spendable, false),
            listed(
                "action:1",
                2_000,
                110,
                ListedBarkVtxoState::Locked {
                    holder: Some(ListedBarkVtxoLockHolder::Action {
                        id: "pay-1".to_owned(),
                    }),
                },
                true,
            ),
            listed(
                "movement:2",
                3_000,
                120,
                ListedBarkVtxoState::Locked {
                    holder: Some(ListedBarkVtxoLockHolder::Movement { id: "4".to_owned() }),
                },
                false,
            ),
            listed(
                "unlocked-holder:3",
                4_000,
                130,
                ListedBarkVtxoState::Locked { holder: None },
                false,
            ),
            listed("spent:4", 5_000, 140, ListedBarkVtxoState::Spent, false),
            listed("exited:5", 6_000, 150, ListedBarkVtxoState::Exited, true),
        ];

        let json = listed_vtxos_to_json(&rows).expect("json");
        let value: serde_json::Value = serde_json::from_str(&json).expect("parse");

        assert_eq!(value[0]["id"], "spend:0");
        assert_eq!(value[0]["amountSats"], 1_000);
        assert_eq!(value[0]["expiryHeight"], 100);
        assert_eq!(value[0]["state"], "spendable");
        assert!(value[0]["lockHolder"].is_null());
        assert_eq!(value[0]["registered"], false);

        assert_eq!(value[1]["state"], "locked");
        assert_eq!(value[1]["lockHolder"]["kind"], "action");
        assert_eq!(value[1]["lockHolder"]["id"], "pay-1");
        assert_eq!(value[1]["registered"], true);

        assert_eq!(value[2]["state"], "locked");
        assert_eq!(value[2]["lockHolder"]["kind"], "movement");
        assert_eq!(value[2]["lockHolder"]["id"], "4");

        assert_eq!(value[3]["state"], "locked");
        assert!(value[3]["lockHolder"].is_null());

        assert_eq!(value[4]["state"], "spent");
        assert!(value[4]["lockHolder"].is_null());

        assert_eq!(value[5]["state"], "exited");
        assert_eq!(value[5]["registered"], true);
        assert!(value[5]["lockHolder"].is_null());
    }

    #[test]
    fn vtxo_list_response_includes_the_chain_tip() {
        let json = vtxo_list_response_json(
            Some(bitcoin_ext::BlockHeight::new(80)),
            &[listed(
                "spend:0",
                1_000,
                100,
                ListedBarkVtxoState::Spendable,
                false,
            )],
        )
        .expect("json");
        let value: serde_json::Value = serde_json::from_str(&json).expect("parse");

        assert_eq!(value["tipHeight"], 80);
        assert_eq!(value["vtxos"][0]["expiryHeight"], 100);
        assert!(value["vtxos"][0]["createdAtUnixSeconds"].is_null());
    }

    #[test]
    fn created_time_is_the_earliest_movement_that_output_the_vtxo() {
        let created_at = earliest_vtxo_created_at_unix_seconds([
            (vec!["later:0", "other:1"], 200),
            (vec!["later:0"], 100),
            (Vec::<&str>::new(), 50),
        ]);

        assert_eq!(created_at.get("later:0"), Some(&100));
        assert_eq!(created_at.get("other:1"), Some(&200));
        assert!(!created_at.contains_key("missing:2"));
    }

    #[test]
    fn vtxo_list_response_includes_a_created_time() {
        let json = vtxo_list_response_json(
            Some(bitcoin_ext::BlockHeight::new(80)),
            &[ListedBarkVtxo {
                created_at_unix_seconds: Some(1_700_000_000),
                ..listed("spend:0", 1_000, 100, ListedBarkVtxoState::Spendable, false)
            }],
        )
        .expect("json");
        let value: serde_json::Value = serde_json::from_str(&json).expect("parse");

        assert_eq!(value["vtxos"][0]["createdAtUnixSeconds"], 1_700_000_000);
    }

    #[test]
    fn vtxo_list_response_keeps_rows_when_the_tip_is_unknown() {
        let json = vtxo_list_response_json(None, &[]).expect("json");
        let value: serde_json::Value = serde_json::from_str(&json).expect("parse");

        assert!(value["tipHeight"].is_null());
        assert!(value["vtxos"].as_array().expect("rows").is_empty());
    }

    fn listed(
        id: &str,
        amount_sats: u64,
        expiry_height: u32,
        state: ListedBarkVtxoState,
        registered: bool,
    ) -> ListedBarkVtxo {
        ListedBarkVtxo {
            id: id.to_owned(),
            amount_sats,
            expiry_height: bitcoin_ext::BlockHeight::new(expiry_height),
            state,
            registered,
            created_at_unix_seconds: None,
        }
    }
}

#[cfg(target_arch = "wasm32")]
mod wasm_export {
    use wasm_bindgen::prelude::*;

    use super::{
        earliest_vtxo_created_at_unix_seconds, listed_bark_vtxo_from_wallet,
        vtxo_list_response_json,
    };
    use crate::session::{bark_error, finish_wallet_operation, take_active_wallet};

    /// Local VTXOs, including spent and exited. Does not require a sync in this session.
    #[wasm_bindgen]
    pub async fn bark_list_vtxos() -> Result<String, JsValue> {
        let wallet = take_active_wallet().map_err(|err| JsValue::from_str(&err))?;
        let operation_result = async {
            let vtxos = wallet.all_vtxos().await.map_err(bark_error)?;
            let mut listed = vtxos
                .iter()
                .map(listed_bark_vtxo_from_wallet)
                .collect::<Vec<_>>();
            // History is only the created-time source. A failed read still lists the coins.
            if let Ok(movements) = wallet.history().await {
                let created_at_by_vtxo_id =
                    earliest_vtxo_created_at_unix_seconds(movements.iter().map(|movement| {
                        (
                            movement
                                .output_vtxos
                                .iter()
                                .map(ToString::to_string)
                                .collect::<Vec<_>>(),
                            movement.time.created_at.timestamp(),
                        )
                    }));
                for vtxo in &mut listed {
                    vtxo.created_at_unix_seconds = created_at_by_vtxo_id.get(&vtxo.id).copied();
                }
            }
            let tip_height = wallet.chain().tip().await.ok();
            vtxo_list_response_json(tip_height, &listed)
        }
        .await;
        finish_wallet_operation(wallet, operation_result).map_err(|err| JsValue::from_str(&err))
    }
}
