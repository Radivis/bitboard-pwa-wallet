use bitcoin::Txid;

use crate::api_types::{
    UnilateralExitLeafStatusDto, UnilateralExitNodeStatusDto, UnilateralExitNodeStatusKind,
    UnilateralExitPhase, UnilateralExitProgressDto, UnilateralExitProgressParams,
};
use crate::constants::{UNILATERAL_EXIT_HOST_TX_CONFIRMATIONS, UNILATERAL_EXIT_STEP_CONFIRMATIONS};
use crate::error::{ArkResult, ArkWasmError};
use crate::esplora_blockchain::EsploraBlockchain;
use crate::outpoint::representative_vout_among_virtual_outpoints;

use super::plan::UnilateralBatchPlan;
use super::proceed::unilateral_exit_step_broadcast_satisfied;
use super::snapshot_ops::dedup_virtual_outpoints;
use crate::session::ArkadeSession;

pub(crate) fn host_tx_reached_finality(confirmations: u64) -> bool {
    confirmations >= u64::from(UNILATERAL_EXIT_HOST_TX_CONFIRMATIONS)
}

pub(crate) fn step_reached_confirmation(confirmations: u64) -> bool {
    confirmations >= u64::from(UNILATERAL_EXIT_STEP_CONFIRMATIONS)
}
/// Do not skip a step this wallet has not yet broadcast, even if Esplora paints it confirmed.
/// `wait_index` is the last step we submitted; the next index stays the cursor.
pub(crate) fn wait_cap_holds_unbroadcast_successor(
    index: usize,
    wait_index: Option<usize>,
) -> bool {
    wait_index.is_some_and(|wait| index > wait)
}

/// How a stored proceed stamp relates to the step the cursor is on now.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum StepWaitRelayDecision {
    /// The stamp is for this step. `/raw` or the stamp itself counts as relayed.
    ThisStep,
    /// The cursor moved back before a later broadcast. `/raw` on this earlier tx is a real relay.
    EarlierBroadcast,
    /// No stamp, or the stamp is an earlier step. Do not trust `/raw` (ASP can index it).
    RequireProceed,
}

/// A reorg can move the cursor onto a step we already broadcast while the stamp still names the
/// child. `/raw` is then a mempool parent, not an unbroadcast successor.
pub(crate) fn step_wait_relay_decision(
    wait_step_index: Option<u32>,
    wait_step_txid: Option<&str>,
    current_step_index: u32,
    current_step_txid: &str,
) -> StepWaitRelayDecision {
    let Some(wait_txid) = wait_step_txid else {
        return StepWaitRelayDecision::RequireProceed;
    };
    if wait_txid == current_step_txid {
        return StepWaitRelayDecision::ThisStep;
    }
    if wait_step_index.is_some_and(|wait_index| wait_index > current_step_index) {
        return StepWaitRelayDecision::EarlierBroadcast;
    }
    StepWaitRelayDecision::RequireProceed
}

#[cfg(test)]
pub(crate) fn first_incomplete_step_from_confirmations(
    confirmations: &[u64],
    wait_index: Option<usize>,
) -> usize {
    for (index, &confs) in confirmations.iter().enumerate() {
        if !step_reached_confirmation(confs) {
            return index;
        }
        if wait_cap_holds_unbroadcast_successor(index, wait_index) {
            return index;
        }
    }
    confirmations.len()
}

pub(crate) fn node_status_label(
    confirmations: u64,
    is_current_step: bool,
) -> UnilateralExitNodeStatusKind {
    if step_reached_confirmation(confirmations) {
        UnilateralExitNodeStatusKind::Confirmed
    } else if is_current_step {
        UnilateralExitNodeStatusKind::InProgress
    } else {
        UnilateralExitNodeStatusKind::Pending
    }
}

/// Wait-capped successors are not complete for this wallet even if Esplora painted them.
pub(crate) fn displayed_unroll_step_confirmations(
    esplora_confirmations: u64,
    index: usize,
    wait_index: Option<usize>,
) -> u64 {
    if wait_cap_holds_unbroadcast_successor(index, wait_index) {
        0
    } else {
        esplora_confirmations
    }
}

pub(crate) fn displayed_unroll_node_status(
    esplora_confirmations: u64,
    index: usize,
    current_step_index: usize,
    wait_index: Option<usize>,
) -> UnilateralExitNodeStatusKind {
    if index == current_step_index {
        return UnilateralExitNodeStatusKind::InProgress;
    }
    if wait_cap_holds_unbroadcast_successor(index, wait_index) {
        return UnilateralExitNodeStatusKind::Pending;
    }
    node_status_label(esplora_confirmations, false)
}

pub(crate) async fn tx_confirmations(
    blockchain: &EsploraBlockchain,
    txid: &Txid,
) -> ArkResult<u64> {
    blockchain.get_tx_confirmations(txid).await
}

impl ArkadeSession {
    pub async fn get_unilateral_exit_progress(
        &self,
        params: UnilateralExitProgressParams,
    ) -> ArkResult<UnilateralExitProgressDto> {
        if params.vtxo_outpoints.is_empty() {
            return Err(ArkWasmError::EmptyVtxoOutpoints);
        }
        let virtual_outpoints = dedup_virtual_outpoints(params.vtxo_outpoints);
        let plan = self.build_unilateral_batch_plan(&virtual_outpoints).await?;
        let blockchain = self.client.blockchain();
        blockchain.prepare_confirmation_scan().await;
        self.mark_unrolled_hosts_at_finality(&plan).await?;
        let current_step_index = self
            .first_incomplete_step_index(blockchain, &plan.ordered_step_txids)
            .await?;
        let current_step_waiting_since = self
            .current_step_waiting_since(blockchain, &plan, current_step_index)
            .await?;
        let current_step_tx_relayed = self
            .current_step_tx_relayed(blockchain, &plan, current_step_index)
            .await?;
        let phase = if current_step_index >= plan.ordered_step_txids.len() {
            UnilateralExitPhase::Complete
        } else if current_step_waiting_since.is_some() || current_step_tx_relayed {
            let step_txid = plan.ordered_step_txids[current_step_index];
            let confirmations = tx_confirmations(blockchain, &step_txid).await?;
            if step_reached_confirmation(confirmations) {
                UnilateralExitPhase::Idle
            } else {
                UnilateralExitPhase::Waiting
            }
        } else {
            UnilateralExitPhase::Idle
        };

        let node_statuses = self
            .node_statuses_for_plan(blockchain, &plan, current_step_index)
            .await?;
        let leaf_statuses = self.leaf_statuses_for_plan(blockchain, &plan).await?;

        Ok(UnilateralExitProgressDto {
            step_index: current_step_index.min(plan.ordered_step_txids.len()) as u32,
            total_steps: plan.ordered_step_txids.len().max(1) as u32,
            phase,
            current_step_waiting_since,
            current_step_tx_relayed,
            node_statuses,
            leaf_statuses,
        })
    }

    pub(super) async fn first_incomplete_step_index(
        &self,
        blockchain: &EsploraBlockchain,
        ordered_step_txids: &[Txid],
    ) -> ArkResult<usize> {
        let wait_index = self
            .wallet_db
            .unilateral_exit_step_wait()
            .map(|record| record.step_index as usize);
        for (index, txid) in ordered_step_txids.iter().enumerate() {
            let confirmations = tx_confirmations(blockchain, txid).await?;
            if !step_reached_confirmation(confirmations)
                || wait_cap_holds_unbroadcast_successor(index, wait_index)
            {
                return Ok(index);
            }
            blockchain.store_confirmed_at_tip(*txid, confirmations);
        }
        Ok(ordered_step_txids.len())
    }

    /// Unified 6-conf stamper for host txs (leaf and intermediate).
    pub(super) async fn mark_unrolled_hosts_at_finality(
        &self,
        _plan: &UnilateralBatchPlan,
    ) -> ArkResult<()> {
        self.reconcile_host_tx_finality().await?;
        Ok(())
    }

    pub(super) fn virtual_tx_is_marked_unrolled(&self, txid: &str) -> ArkResult<bool> {
        let snapshot = self.wallet_db.snapshot().offchain_vtxo_snapshot;
        let Some(snapshot) = snapshot else {
            return Ok(false);
        };
        Ok(snapshot
            .virtual_tx_outpoints
            .iter()
            .any(|record| record.txid == txid && record.is_unrolled))
    }
    pub(super) async fn node_statuses_for_plan(
        &self,
        blockchain: &EsploraBlockchain,
        plan: &UnilateralBatchPlan,
        current_step_index: usize,
    ) -> ArkResult<Vec<UnilateralExitNodeStatusDto>> {
        let wait_index = self
            .wallet_db
            .unilateral_exit_step_wait()
            .map(|record| record.step_index as usize);
        let mut statuses = Vec::new();
        for (index, txid) in plan.ordered_step_txids.iter().enumerate() {
            let esplora_confirmations = tx_confirmations(blockchain, txid).await?;
            statuses.push(UnilateralExitNodeStatusDto {
                txid: txid.to_string(),
                confirmations: displayed_unroll_step_confirmations(
                    esplora_confirmations,
                    index,
                    wait_index,
                ),
                status: displayed_unroll_node_status(
                    esplora_confirmations,
                    index,
                    current_step_index,
                    wait_index,
                ),
            });
        }
        Ok(statuses)
    }

    pub(super) async fn leaf_statuses_for_plan(
        &self,
        blockchain: &EsploraBlockchain,
        plan: &UnilateralBatchPlan,
    ) -> ArkResult<Vec<UnilateralExitLeafStatusDto>> {
        let mut statuses = Vec::new();
        for leaf in &plan.leaves {
            let vtxo_txid = leaf.leaf_txid.to_string();
            let leaf_txid = leaf.leaf_txid;
            let representative_vout =
                representative_vout_among_virtual_outpoints(&leaf.sibling_outpoints);
            let confirmations = tx_confirmations(blockchain, &leaf_txid).await?;
            statuses.push(UnilateralExitLeafStatusDto {
                txid: vtxo_txid.clone(),
                vout: representative_vout,
                confirmations,
                is_unrolled: self.virtual_tx_is_marked_unrolled(&vtxo_txid)?,
            });
        }
        Ok(statuses)
    }

    pub(super) async fn current_step_waiting_since(
        &self,
        blockchain: &EsploraBlockchain,
        plan: &UnilateralBatchPlan,
        current_step_index: usize,
    ) -> ArkResult<Option<i64>> {
        if current_step_index >= plan.ordered_step_txids.len() {
            self.wallet_db.clear_unilateral_exit_step_wait();
            return Ok(None);
        }

        let step_txid = plan.ordered_step_txids[current_step_index];
        let confirmations = tx_confirmations(blockchain, &step_txid).await?;
        let step_wait = self.wallet_db.unilateral_exit_step_wait();
        let wait_matches_current = step_wait
            .as_ref()
            .is_some_and(|record| record.step_txid == step_txid.to_string());
        if wait_matches_current && step_reached_confirmation(confirmations) {
            self.wallet_db.clear_unilateral_exit_step_wait();
            return Ok(None);
        }

        Ok(self
            .wallet_db
            .unilateral_exit_step_wait()
            .filter(|record| record.step_txid == step_txid.to_string())
            .map(|record| record.started_at))
    }

    pub(super) async fn current_step_tx_relayed(
        &self,
        blockchain: &EsploraBlockchain,
        plan: &UnilateralBatchPlan,
        current_step_index: usize,
    ) -> ArkResult<bool> {
        if current_step_index >= plan.ordered_step_txids.len() {
            return Ok(true);
        }
        let step_txid = plan.ordered_step_txids[current_step_index];
        let step_wait = self.wallet_db.unilateral_exit_step_wait();
        let decision = step_wait_relay_decision(
            step_wait.as_ref().map(|record| record.step_index),
            step_wait.as_ref().map(|record| record.step_txid.as_str()),
            current_step_index as u32,
            &step_txid.to_string(),
        );
        match decision {
            StepWaitRelayDecision::RequireProceed => Ok(false),
            StepWaitRelayDecision::ThisStep => {
                let raw_relayed = blockchain.is_tx_relayed_on_network(&step_txid).await?;
                Ok(unilateral_exit_step_broadcast_satisfied(
                    raw_relayed,
                    &step_txid,
                    step_wait.as_ref(),
                ))
            }
            StepWaitRelayDecision::EarlierBroadcast => {
                blockchain.is_tx_relayed_on_network(&step_txid).await
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api_types::UnilateralExitNodeStatusKind;

    #[test]
    fn host_tx_finality_requires_six_confirmations() {
        assert!(!host_tx_reached_finality(5));
        assert!(host_tx_reached_finality(6));
        assert!(host_tx_reached_finality(10));
    }
    #[test]
    fn wait_cap_does_not_skip_sibling_checkpoint_after_last_broadcast() {
        let confs = [1, 1, 1, 1, 0];
        assert_eq!(
            first_incomplete_step_from_confirmations(&confs, Some(1)),
            2,
            "after wait at index 1, do not skip Esplora-confirmed index 2"
        );
        assert_eq!(first_incomplete_step_from_confirmations(&confs, Some(2)), 3);
        assert_eq!(
            first_incomplete_step_from_confirmations(&confs, None),
            4,
            "without a wait stamp, Esplora confs still skip to the first 0-conf"
        );
    }

    #[test]
    fn rewound_step_trusts_raw_when_the_stamp_names_a_later_broadcast() {
        assert_eq!(
            step_wait_relay_decision(Some(2), Some("child"), 1, "parent"),
            StepWaitRelayDecision::EarlierBroadcast
        );
    }

    #[test]
    fn matching_stamp_is_this_step_even_when_indexes_differ() {
        assert_eq!(
            step_wait_relay_decision(Some(4), Some("same"), 1, "same"),
            StepWaitRelayDecision::ThisStep
        );
    }

    #[test]
    fn missing_stamp_or_earlier_stamp_requires_a_proceed() {
        assert_eq!(
            step_wait_relay_decision(None, None, 1, "parent"),
            StepWaitRelayDecision::RequireProceed
        );
        assert_eq!(
            step_wait_relay_decision(Some(0), Some("parent"), 1, "child"),
            StepWaitRelayDecision::RequireProceed
        );
    }

    #[test]
    fn wait_cap_still_rewinds_when_an_earlier_step_drops_to_zero_conf() {
        let confs = [1, 0, 1, 1];
        assert_eq!(first_incomplete_step_from_confirmations(&confs, Some(2)), 1);
    }

    #[test]
    fn wait_capped_sibling_does_not_display_as_confirmed() {
        assert_eq!(displayed_unroll_step_confirmations(2, 4, Some(2)), 0);
        assert_eq!(
            displayed_unroll_node_status(2, 4, 3, Some(2)),
            UnilateralExitNodeStatusKind::Pending
        );
        assert_eq!(
            displayed_unroll_node_status(2, 3, 3, Some(2)),
            UnilateralExitNodeStatusKind::InProgress
        );
        assert_eq!(
            displayed_unroll_node_status(3, 2, 3, Some(2)),
            UnilateralExitNodeStatusKind::Confirmed
        );
    }
}
