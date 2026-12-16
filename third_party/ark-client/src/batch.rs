use crate::batch_join_hooks::is_batch_join_aborted;
use crate::batch_join_hooks::notify_intent_registered;
use crate::batch_join_hooks::BatchJoinInFlightGuard;
use crate::batch_join_hooks::BATCH_JOIN_ABORTED_MESSAGE;
use crate::error::ErrorContext as _;
use crate::swap_storage::SwapStorage;
use crate::utils::sleep;
use crate::utils::timeout_op;
use crate::wallet::OnchainWallet;
use crate::Blockchain;
use crate::Client;
use crate::Error;
use crate::GetVtxosRequestFilter;
use ark_core::batch;
use ark_core::batch::aggregate_nonces;
use ark_core::batch::complete_delegate_forfeit_txs;
use ark_core::batch::create_and_sign_forfeit_txs;
use ark_core::batch::create_asset_preservation_packet;
use ark_core::batch::generate_nonce_tree;
use ark_core::batch::sign_batch_tree_tx;
use ark_core::batch::sign_commitment_psbt;
use ark_core::batch::Delegate;
use ark_core::batch::NonceKps;
use ark_core::contract::SpendPathKind;
use ark_core::intent;
use ark_core::script::extract_checksig_pubkeys;
use ark_core::server;
use ark_core::server::BatchTreeEventType;
use ark_core::server::PartialSigTree;
use ark_core::server::StreamEvent;
use ark_core::ArkAddress;
use ark_core::ArkNote;
use ark_core::ExplorerUtxo;
use ark_core::TxGraph;
use backon::ExponentialBuilder;
use backon::Retryable;
use bitcoin::hashes::sha256;
use bitcoin::hashes::Hash;
use bitcoin::hex::DisplayHex;
use bitcoin::key::Keypair;
use bitcoin::key::Secp256k1;
use bitcoin::psbt;
use bitcoin::secp256k1;
use bitcoin::secp256k1::schnorr;
use bitcoin::secp256k1::PublicKey;
use bitcoin::Address;
use bitcoin::Amount;
use bitcoin::OutPoint;
use bitcoin::Psbt;
use bitcoin::SignedAmount;
use bitcoin::TxOut;
use bitcoin::Txid;
use bitcoin::XOnlyPublicKey;
use futures::StreamExt;
use rand::CryptoRng;
use rand::Rng;
use std::collections::HashMap;
use std::collections::HashSet;

/// Outcome of registering a batch intent and waiting for the round.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum JoinBatchOutcome {
    /// The round committed.
    Completed(Txid),
    /// The intent is registered and the round did not finish in this call.
    Waiting(RegisteredBatchIntent),
}

impl JoinBatchOutcome {
    pub fn completed_txid(self) -> Result<Txid, Error> {
        match self {
            Self::Completed(txid) => Ok(txid),
            Self::Waiting(intent) => Err(Error::ad_hoc(format!(
                "batch intent {} is registered and still waiting",
                intent.intent_id
            ))),
        }
    }
}

/// Intent the operator accepted, kept so the wallet can cancel or retry it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RegisteredBatchIntent {
    pub intent_id: String,
    pub onchain_outpoints: Vec<OutPoint>,
    pub vtxo_outpoints: Vec<OutPoint>,
}

/// Post-register batch events must outlast a Mutinynet session duration.
const BATCH_EVENT_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(180);

impl<B, W, S> Client<B, W, S>
where
    B: Blockchain,
    W: OnchainWallet,
    S: SwapStorage + 'static,
{
    /// Settle _all_ prior VTXOs and boarding outputs into the next batch, generating new confirmed
    /// VTXOs.
    ///
    /// Most callers should prefer [`Self::settle`], which only renews VTXOs that have actually
    /// expired. Settling unexpired VTXOs is rarely necessary.
    pub async fn settle_all<R>(&self, rng: &mut R) -> Result<Option<Txid>, Error>
    where
        R: Rng + CryptoRng + Clone,
    {
        self.settle_at(crate::utils::unix_now()?, rng).await
    }

    pub(crate) async fn settle_at<R>(&self, now: i64, rng: &mut R) -> Result<Option<Txid>, Error>
    where
        R: Rng + CryptoRng + Clone,
    {
        let server_info = self.server_info().await?;

        // Get off-chain address and send all funds to this address, no change output 🦄
        let (to_address, _) = self.get_offchain_address_with_server_info(&server_info)?;

        let (boarding_inputs, vtxo_inputs, total_amount) = self
            .fetch_commitment_transaction_inputs(&server_info, now)
            .await?;

        tracing::debug!(
            offchain_adress = %to_address.encode(),
            ?boarding_inputs,
            ?vtxo_inputs,
            "Attempting to settle outputs"
        );

        if boarding_inputs.is_empty() && vtxo_inputs.is_empty() {
            tracing::debug!("No inputs to board with");
            return Ok(None);
        }

        let to_amount = self.board_to_amount_after_intent_fee(
            server_info.dust,
            &boarding_inputs,
            &vtxo_inputs,
            total_amount,
            &to_address,
        )?;

        let join_next_batch = || async {
            self.join_next_batch(
                &mut rng.clone(),
                &server_info,
                boarding_inputs.clone(),
                vtxo_inputs.clone(),
                BatchOutputType::Board {
                    to_address,
                    to_amount,
                },
                false,
            )
            .await?
            .completed_txid()
        };

        // Joining a batch can fail depending on the timing, so we try a few times.
        let commitment_txid = join_next_batch
            .retry(ExponentialBuilder::default().with_max_times(0))
            .sleep(sleep)
            .when(|err| !err.is_server_info_changed())
            .notify(|err: &Error, dur: std::time::Duration| {
                tracing::warn!("Retrying joining next batch after {dur:?}. Error: {err}",);
            })
            .await
            .context("Failed to join batch")?;

        tracing::info!(%commitment_txid, "Settlement success");

        Ok(Some(commitment_txid))
    }

    /// Settle prior VTXOs that have expired or are recoverable, together with all available
    /// boarding outputs, into the next batch, generating new confirmed VTXOs.
    ///
    /// Healthy (unexpired) VTXOs are left untouched. This is the path callers typically want when
    /// periodically renewing their wallet: healthy VTXOs do not need to be touched, and including
    /// them would only inflate batch fees. Boarding outputs are always included because callers
    /// generally want freshly funded coins to enter the Ark.
    ///
    /// NOTE: sub-dust recoverable VTXOs can only be rescued when their combined value exceeds the
    /// server's dust threshold; otherwise the batch protocol rejects the settlement with a
    /// `cannot settle into sub-dust VTXO` error. When the wallet holds isolated sub-dust amounts,
    /// fall back to [`Self::settle_all`], which can roll them in alongside healthy VTXOs that
    /// act as carrier value.
    pub async fn settle<R>(&self, rng: &mut R) -> Result<Option<Txid>, Error>
    where
        R: Rng + CryptoRng + Clone,
    {
        let server_info = self.server_info().await?;

        let vtxo_list = self
            .list_vtxos_with_server_info(&server_info, Some(GetVtxosRequestFilter::Renewable))
            .await?;
        let vtxo_outpoints: Vec<OutPoint> = vtxo_list
            .recoverable()
            .map(|entry| entry.vtxo().outpoint)
            .collect();

        let (boarding_inputs, _, _) = self
            .fetch_commitment_transaction_inputs(&server_info, crate::utils::unix_now()?)
            .await?;
        let boarding_outpoints: Vec<OutPoint> =
            boarding_inputs.iter().map(|i| i.outpoint()).collect();

        if vtxo_outpoints.is_empty() && boarding_outpoints.is_empty() {
            tracing::debug!("No expired/recoverable VTXOs or boarding outputs to settle");
            return Ok(None);
        }

        tracing::debug!(
            num_vtxos = vtxo_outpoints.len(),
            num_boarding = boarding_outpoints.len(),
            "Attempting to settle expired/recoverable VTXOs and boarding outputs"
        );

        self.settle_vtxos_with_server_info(
            rng,
            &server_info,
            &vtxo_outpoints,
            &boarding_outpoints,
            false,
        )
        .await?
        .map(JoinBatchOutcome::completed_txid)
        .transpose()
    }

    /// Settle _all_ prior VTXOs, boarding outputs, and the provided ArkNotes into the next batch.
    ///
    /// ArkNotes are bearer tokens that can be redeemed by revealing their preimage.
    /// This method combines them with regular VTXOs and boarding outputs into a single
    /// settlement transaction.
    pub async fn settle_with_notes<R>(
        &self,
        rng: &mut R,
        notes: Vec<ArkNote>,
    ) -> Result<Option<Txid>, Error>
    where
        R: Rng + CryptoRng + Clone,
    {
        let server_info = self.server_info().await?;

        let (to_address, _) = self.get_offchain_address_with_server_info(&server_info)?;

        let (boarding_inputs, vtxo_inputs, mut total_amount) = self
            .fetch_commitment_transaction_inputs(&server_info, crate::utils::unix_now()?)
            .await?;

        // Convert arknotes to intent inputs and add their value to total
        let note_inputs: Vec<intent::Input> = notes
            .iter()
            .map(|note| {
                total_amount += note.value();
                note.to_intent_input()
            })
            .collect::<Result<Vec<_>, _>>()?;

        // Combine VTXO inputs with note inputs
        let all_vtxo_inputs: Vec<intent::Input> =
            vtxo_inputs.into_iter().chain(note_inputs).collect();

        tracing::debug!(
            offchain_address = %to_address.encode(),
            ?boarding_inputs,
            num_vtxo_inputs = all_vtxo_inputs.len(),
            num_notes = notes.len(),
            %total_amount,
            "Attempting to settle outputs with notes"
        );

        if boarding_inputs.is_empty() && all_vtxo_inputs.is_empty() {
            tracing::debug!("No inputs to settle");
            return Ok(None);
        }

        let to_amount = self.board_to_amount_after_intent_fee(
            server_info.dust,
            &boarding_inputs,
            &all_vtxo_inputs,
            total_amount,
            &to_address,
        )?;

        let join_next_batch = || async {
            self.join_next_batch(
                &mut rng.clone(),
                &server_info,
                boarding_inputs.clone(),
                all_vtxo_inputs.clone(),
                BatchOutputType::Board {
                    to_address,
                    to_amount,
                },
                false,
            )
            .await?
            .completed_txid()
        };

        let commitment_txid = join_next_batch
            .retry(ExponentialBuilder::default().with_max_times(0))
            .sleep(sleep)
            .when(|err| !err.is_server_info_changed())
            .notify(|err: &Error, dur: std::time::Duration| {
                tracing::warn!("Retrying joining next batch after {dur:?}. Error: {err}");
            })
            .await
            .context("Failed to join batch")?;

        tracing::info!(%commitment_txid, num_notes = notes.len(), "Settlement with notes success");

        Ok(Some(commitment_txid))
    }

    /// Settle specific VTXOs and boarding outputs by outpoint into the next batch, generating new
    /// confirmed VTXOs.
    ///
    /// Unlike [`Self::settle`], this method allows the caller to specify exactly which VTXOs and
    /// boarding outputs to settle by providing their outpoints.
    pub async fn settle_vtxos<R>(
        &self,
        rng: &mut R,
        vtxo_outpoints: &[OutPoint],
        boarding_outpoints: &[OutPoint],
    ) -> Result<Option<JoinBatchOutcome>, Error>
    where
        R: Rng + CryptoRng + Clone,
    {
        let server_info = self.server_info().await?;
        self.settle_vtxos_with_server_info(
            rng,
            &server_info,
            vtxo_outpoints,
            boarding_outpoints,
            true,
        )
        .await
    }

    pub(crate) async fn settle_vtxos_with_server_info<R>(
        &self,
        rng: &mut R,
        server_info: &server::Info,
        vtxo_outpoints: &[OutPoint],
        boarding_outpoints: &[OutPoint],
        persist_waiting: bool,
    ) -> Result<Option<JoinBatchOutcome>, Error>
    where
        R: Rng + CryptoRng + Clone,
    {
        // Get off-chain address and send all funds to this address, no change output.
        let (to_address, _) = self.get_offchain_address_with_server_info(server_info)?;

        let (all_boarding_inputs, all_vtxo_inputs, _) = self
            .fetch_commitment_transaction_inputs(server_info, crate::utils::unix_now()?)
            .await?;

        // Filter boarding inputs to only those specified.
        let boarding_inputs: Vec<_> = all_boarding_inputs
            .into_iter()
            .filter(|input| boarding_outpoints.contains(&input.outpoint()))
            .collect();

        // Filter VTXO inputs to only those specified.
        let vtxo_inputs: Vec<_> = all_vtxo_inputs
            .into_iter()
            .filter(|input| vtxo_outpoints.contains(&input.outpoint()))
            .collect();

        // Recalculate total amount from filtered inputs.
        let total_amount = boarding_inputs
            .iter()
            .map(|i| i.amount())
            .chain(vtxo_inputs.iter().map(|i| i.amount()))
            .fold(Amount::ZERO, |acc, a| acc + a);

        tracing::debug!(
            offchain_address = %to_address.encode(),
            ?boarding_inputs,
            ?vtxo_inputs,
            %total_amount,
            "Attempting to settle specific outputs"
        );

        if boarding_inputs.is_empty() && vtxo_inputs.is_empty() {
            tracing::debug!("No matching inputs to settle");
            return Ok(None);
        }

        let to_amount = self.board_to_amount_after_intent_fee(
            server_info.dust,
            &boarding_inputs,
            &vtxo_inputs,
            total_amount,
            &to_address,
        )?;

        let join_next_batch = || async {
            self.join_next_batch(
                &mut rng.clone(),
                server_info,
                boarding_inputs.clone(),
                vtxo_inputs.clone(),
                BatchOutputType::Board {
                    to_address,
                    to_amount,
                },
                persist_waiting,
            )
            .await
        };

        // Joining a batch can fail depending on the timing, so we try a few times.
        let commitment_txid = join_next_batch
            .retry(ExponentialBuilder::default().with_max_times(0))
            .sleep(sleep)
            .when(|err| !err.is_server_info_changed())
            .notify(|err: &Error, dur: std::time::Duration| {
                tracing::warn!("Retrying joining next batch after {dur:?}. Error: {err}",);
            })
            .await
            .context("Failed to join batch")?;

        if let JoinBatchOutcome::Completed(commitment_txid) = &commitment_txid {
            tracing::info!(%commitment_txid, "Settlement of specific VTXOs success");
        }

        Ok(Some(commitment_txid))
    }

    /// Boarding intents must reserve the operator intent fee in the offchain output amount
    /// (inputs − outputs). arkd rejects RegisterIntent when the implicit fee is zero.
    pub(crate) fn board_to_amount_after_intent_fee(
        &self,
        dust: Amount,
        boarding_inputs: &[batch::OnChainInput],
        vtxo_inputs: &[intent::Input],
        total_amount: Amount,
        to_address: &ArkAddress,
    ) -> Result<Amount, Error> {
        let intent_fee =
            self.eval_board_intent_fee(boarding_inputs, vtxo_inputs, total_amount, to_address)?;
        let to_amount = total_amount.checked_sub(intent_fee).ok_or_else(|| {
            Error::ad_hoc(format!(
                "insufficient balance for boarding intent fee: {total_amount} < {intent_fee}"
            ))
        })?;
        if to_amount < dust {
            return Err(Error::ad_hoc(format!(
                "cannot settle into sub-dust VTXO after intent fee: {to_amount} < {dust}"
            )));
        }
        Ok(to_amount)
    }

    fn eval_board_intent_fee(
        &self,
        boarding_inputs: &[batch::OnChainInput],
        vtxo_inputs: &[intent::Input],
        gross_output_amount: Amount,
        to_address: &ArkAddress,
    ) -> Result<Amount, Error> {
        let offchain_outputs = [ark_fees::Output {
            amount: gross_output_amount.to_sat(),
            script: to_address.to_p2tr_script_pubkey().to_string(),
        }];
        self.eval_intent_fee(boarding_inputs, vtxo_inputs, &offchain_outputs, &[])
    }

    /// Full operator intent fee for a collaborative exit: every selected input, the on-chain
    /// payout, and Ark change when it is present. arkd rejects RegisterIntent when the reserved
    /// gap is only the flat on-chain output fee.
    fn eval_offboard_intent_fee(
        &self,
        boarding_inputs: &[batch::OnChainInput],
        vtxo_inputs: &[intent::Input],
        onchain_script: &str,
        onchain_amount: Amount,
        change_script: &str,
        change_amount: Amount,
    ) -> Result<Amount, Error> {
        let onchain_outputs = [ark_fees::Output {
            amount: onchain_amount.to_sat(),
            script: onchain_script.to_string(),
        }];
        let offchain_outputs = if change_amount > Amount::ZERO {
            vec![ark_fees::Output {
                amount: change_amount.to_sat(),
                script: change_script.to_string(),
            }]
        } else {
            Vec::new()
        };
        self.eval_intent_fee(
            boarding_inputs,
            vtxo_inputs,
            &offchain_outputs,
            &onchain_outputs,
        )
    }

    fn eval_intent_fee(
        &self,
        boarding_inputs: &[batch::OnChainInput],
        vtxo_inputs: &[intent::Input],
        offchain_outputs: &[ark_fees::Output],
        onchain_outputs: &[ark_fees::Output],
    ) -> Result<Amount, Error> {
        let onchain_inputs: Vec<ark_fees::OnchainInput> = boarding_inputs
            .iter()
            .map(|input| ark_fees::OnchainInput {
                amount: input.amount().to_sat(),
            })
            .collect();
        let mut offchain_inputs = Vec::with_capacity(vtxo_inputs.len());
        for input in vtxo_inputs {
            if let Some(fee_input) = offchain_fee_input_from_intent(input)? {
                offchain_inputs.push(fee_input);
            }
        }
        let fee = self
            .with_server_state(|state| {
                state.fee_estimator.eval(
                    &offchain_inputs,
                    &onchain_inputs,
                    offchain_outputs,
                    onchain_outputs,
                )
            })?
            .map_err(|error| Error::ad_hoc(error.to_string()))?;
        Ok(Amount::from_sat(fee.to_satoshis()))
    }

    /// Settle _some_ prior VTXOs and boarding outputs into the next batch, generating UTXOs as
    /// outputs to a new commitment transaction.
    pub async fn collaborative_redeem<R>(
        &self,
        rng: &mut R,
        to_address: Address,
        to_amount: Amount,
    ) -> Result<Txid, Error>
    where
        R: Rng + CryptoRng + Clone,
    {
        let PreparedOffboard {
            server_info,
            boarding_inputs,
            vtxo_inputs,
            to_address,
            change_address,
            settlement,
        } = self
            .prepare_offboard_excluding_vtxos(to_address, to_amount, &HashSet::new())
            .await?;

        tracing::info!(
            %to_address,
            send_amount = %settlement.onchain_amount,
            fee = %settlement.reserved_fee,
            change_address = %change_address.encode(),
            change_amount = %settlement.change_amount,
            ?boarding_inputs,
            "Attempting to collaboratively redeem outputs"
        );

        let join_next_batch = || async {
            self.join_next_batch(
                &mut rng.clone(),
                &server_info,
                boarding_inputs.clone(),
                vtxo_inputs.clone(),
                BatchOutputType::OffBoard {
                    to_address: to_address.clone(),
                    to_amount: settlement.onchain_amount,
                    change_address,
                    change_amount: settlement.change_amount,
                },
                false,
            )
            .await?
            .completed_txid()
        };

        // Joining a batch can fail depending on the timing, so we try a few times.
        let commitment_txid = join_next_batch
            .retry(ExponentialBuilder::default().with_max_times(3))
            .sleep(sleep)
            .when(|err| !err.is_server_info_changed())
            .notify(|err: &Error, dur: std::time::Duration| {
                tracing::warn!("Retrying joining next batch after {dur:?}. Error: {err}");
            })
            .await
            .context("Failed to join batch")?;

        tracing::info!(%commitment_txid, "Collaborative redeem success");

        Ok(commitment_txid)
    }

    /// Settle a selection of VTXOs into the next batch, generating UTXOs as
    /// outputs to a new commitment transaction.
    pub async fn collaborative_redeem_vtxo_selection<R>(
        &self,
        rng: &mut R,
        input_vtxos: impl Iterator<Item = OutPoint> + Clone,
        to_address: Address,
        to_amount: Amount,
    ) -> Result<Txid, Error>
    where
        R: Rng + CryptoRng + Clone,
    {
        let PreparedVtxoSelectionOffboard {
            server_info,
            vtxo_inputs,
            to_address,
            change_address,
            settlement,
        } = self
            .prepare_offboard_vtxo_selection(input_vtxos, to_address, to_amount)
            .await?;

        tracing::info!(
            %to_address,
            send_amount = %settlement.onchain_amount,
            fee = %settlement.reserved_fee,
            change_address = %change_address.encode(),
            change_amount = %settlement.change_amount,
            "Attempting to collaboratively redeem outputs"
        );

        let join_next_batch = || async {
            self.join_next_batch(
                &mut rng.clone(),
                &server_info,
                Vec::new(),
                vtxo_inputs.clone(),
                BatchOutputType::OffBoard {
                    to_address: to_address.clone(),
                    to_amount: settlement.onchain_amount,
                    change_address,
                    change_amount: settlement.change_amount,
                },
                false,
            )
            .await?
            .completed_txid()
        };

        // Joining a batch can fail depending on the timing, so we try a few times.
        let commitment_txid = join_next_batch
            .retry(ExponentialBuilder::default().with_max_times(3))
            .sleep(sleep)
            .when(|err| !err.is_server_info_changed())
            .notify(|err: &Error, dur: std::time::Duration| {
                tracing::warn!("Retrying joining next batch after {dur:?}. Error: {err}");
            })
            .await
            .context("Failed to join batch")?;

        tracing::info!(%commitment_txid, "Collaborative redeem success");

        Ok(commitment_txid)
    }

    pub(crate) async fn selected_batch_settleable_vtxo_inputs(
        &self,
        server_info: &server::Info,
        input_vtxos: impl IntoIterator<Item = OutPoint>,
    ) -> Result<Vec<intent::Input>, Error> {
        let requested: HashSet<OutPoint> = input_vtxos.into_iter().collect();

        let vtxo_list = self
            .list_vtxos_with_server_info(server_info, Some(GetVtxosRequestFilter::Renewable))
            .await
            .context("failed to get VTXO list")?;
        let now = crate::utils::unix_now()?;

        let matching_unspent = vtxo_list
            .all_unspent()
            .filter(|entry| requested.contains(&entry.vtxo().outpoint))
            .collect::<Vec<_>>();

        let settleable = vtxo_list
            .batch_settleable_at(server_info, now)
            .filter(|entry| requested.contains(&entry.vtxo().outpoint))
            .collect::<Vec<_>>();
        let settleable_outpoints = settleable
            .iter()
            .map(|entry| entry.vtxo().outpoint)
            .collect::<HashSet<_>>();

        let blocked = matching_unspent
            .iter()
            .filter(|entry| !settleable_outpoints.contains(&entry.vtxo().outpoint))
            .map(|entry| entry.vtxo().outpoint.to_string())
            .collect::<Vec<_>>();
        if !blocked.is_empty() {
            return Err(Error::ad_hoc(format!(
                "selected VTXO outpoints are not batch-settleable because their signer cutoff has passed: {}",
                blocked.join(", ")
            )));
        }

        settleable
            .into_iter()
            .map(intent_input_from_annotated_vtxo)
            .collect::<Result<Vec<_>, Error>>()
    }

    /// Generate a delegate for settling VTXOs on behalf of the owner.
    ///
    /// The owner pre-signs the intent and forfeit transactions, allowing another party to complete
    /// the settlement at a later time using the provided `delegate_cosigner_pk`.
    ///
    /// # Arguments
    ///
    /// * `delegate_cosigner_pk` - The cosigner public key that the delegate will use
    /// * `select_recoverable_vtxos` - Whether to include recoverable VTXOs
    ///
    /// # Returns
    ///
    /// A [`Delegate`] struct containing all the pre-signed data needed for settlement.
    pub async fn generate_delegate(
        &self,
        delegate_cosigner_pk: PublicKey,
    ) -> Result<Delegate, Error> {
        self.generate_delegate_excluding_vtxos(delegate_cosigner_pk, &HashSet::new())
            .await
    }

    pub async fn generate_delegate_excluding_vtxos(
        &self,
        delegate_cosigner_pk: PublicKey,
        exclude_vtxos: &HashSet<OutPoint>,
    ) -> Result<Delegate, Error> {
        let server_info = self.server_info().await?;

        // Get off-chain address and send all funds to this address.
        let (to_address, _) = self.get_offchain_address_with_server_info(&server_info)?;

        // Simply collect all VTXOs that can be settled.
        let (_, mut vtxo_inputs, _) = self
            .fetch_commitment_transaction_inputs(&server_info, crate::utils::unix_now()?)
            .await?;
        vtxo_inputs.retain(|input| !exclude_vtxos.contains(&input.outpoint()));

        let total_amount = vtxo_inputs
            .iter()
            .fold(Amount::ZERO, |acc, v| acc + v.amount());

        if vtxo_inputs.is_empty() {
            return Err(Error::ad_hoc("no inputs to settle via delegate"));
        }

        let mut outputs = vec![intent::Output::Offchain(TxOut {
            value: total_amount,
            script_pubkey: to_address.to_p2tr_script_pubkey(),
        })];

        if let Some(packet) = create_asset_preservation_packet(&vtxo_inputs, &outputs)? {
            outputs.push(intent::Output::AssetPacket(packet.to_txout()));
        }

        let delegate = batch::prepare_delegate_psbts(
            vtxo_inputs,
            outputs,
            delegate_cosigner_pk,
            &server_info.forfeit_address,
            server_info.dust,
        )?;

        Ok(delegate)
    }

    /// Sign a set of delegate PSBTs, including the intent PSBT and the forfeit PSBTs.
    pub fn sign_delegate_psbts(
        &self,
        intent_psbt: &mut Psbt,
        forfeit_psbts: &mut [Psbt],
    ) -> Result<(), Error> {
        let sign_fn =
            |input: &mut psbt::Input,
             msg: secp256k1::Message|
             -> Result<Vec<(schnorr::Signature, XOnlyPublicKey)>, ark_core::Error> {
                match &input.witness_script {
                    None => Err(ark_core::Error::ad_hoc(
                        "Missing witness script for psbt::Input",
                    )),
                    Some(script) => {
                        let mut res = vec![];
                        let pks = extract_checksig_pubkeys(script);
                        for pk in pks {
                            if let Ok(keypair) = self.keypair_by_pk(&pk) {
                                let sig = Secp256k1::new().sign_schnorr_no_aux_rand(&msg, &keypair);
                                let pk = keypair.x_only_public_key().0;
                                res.push((sig, pk));
                            }
                        }
                        Ok(res)
                    }
                }
            };

        batch::sign_delegate_psbts(sign_fn, intent_psbt, forfeit_psbts)?;

        Ok(())
    }

    /// Settle a delegate by completing the batch protocol using pre-signed data.
    ///
    /// This method allows Bob to settle Alice's VTXOs using the pre-signed intent and forfeit
    /// transactions from the [`Delegate`] struct.
    ///
    /// # Arguments
    ///
    /// * `rng` - Random number generator for nonce generation
    /// * `delegate` - The delegate struct containing pre-signed data
    /// * `own_cosigner_kp` - Bob's cosigner keypair (must match the delegate_cosigner_pk)
    ///
    /// # Returns
    ///
    /// The commitment transaction ID if successful.
    pub async fn settle_delegate<R>(
        &self,
        rng: &mut R,
        delegate: Delegate,
        own_cosigner_kp: Keypair,
    ) -> Result<Txid, Error>
    where
        R: Rng + CryptoRng,
    {
        // Verify the cosigner key matches
        if own_cosigner_kp.public_key() != delegate.delegate_cosigner_pk {
            return Err(Error::ad_hoc(
                "provided cosigner keypair does not match delegate_cosigner_pk",
            ));
        }

        let server_info = self.server_info().await?;

        // Register the pre-signed intent
        let intent_id = timeout_op(
            self.inner.timeout,
            self.network_client()
                .register_intent(delegate.intent.clone()),
        )
        .await
        .context("failed to register delegated intent")??;

        tracing::debug!(intent_id, "Registered delegated intent");

        let network_client = self.network_client();

        #[derive(Debug, PartialEq, Eq)]
        enum Step {
            Start,
            BatchStarted,
            BatchSigningStarted,
            Finalized,
        }

        impl Step {
            fn next(&self) -> Step {
                match self {
                    Step::Start => Step::BatchStarted,
                    Step::BatchStarted => Step::BatchSigningStarted,
                    Step::BatchSigningStarted => Step::Finalized,
                    Step::Finalized => Step::Finalized,
                }
            }
        }

        let mut step = Step::Start;

        let own_cosigner_kps = [own_cosigner_kp];
        let own_cosigner_pks = own_cosigner_kps
            .iter()
            .map(|k| k.public_key())
            .collect::<Vec<_>>();

        let mut batch_id: Option<String> = None;

        let vtxo_input_outpoints = delegate
            .forfeit_psbts
            .iter()
            .map(|psbt| psbt.unsigned_tx.input[0].previous_output)
            .collect::<Vec<_>>();

        let topics = vtxo_input_outpoints
            .iter()
            .map(ToString::to_string)
            .chain(
                own_cosigner_pks
                    .iter()
                    .map(|pk| pk.serialize().to_lower_hex_string()),
            )
            .collect();

        let mut stream = network_client.get_event_stream(topics).await?;

        let (ark_forfeit_pk, _) = server_info.forfeit_pk.x_only_public_key();

        let mut unsigned_commitment_tx = None;

        let mut vtxo_batch_tree_graph_chunks = Some(Vec::new());
        let mut vtxo_batch_tree_graph: Option<TxGraph> = None;

        let mut connectors_graph_chunks = Some(Vec::new());
        let mut batch_expiry = None;

        let mut agg_nonce_pks = HashMap::new();

        let mut our_nonce_trees: Option<HashMap<Keypair, NonceKps>> = None;

        loop {
            if is_batch_join_aborted() {
                return Err(Error::ad_hoc(BATCH_JOIN_ABORTED_MESSAGE));
            }
            match timeout_op(BATCH_EVENT_TIMEOUT, stream.next())
                .await
                .context("timed out waiting for batch event")?
            {
                Some(Ok(event)) => match event {
                    StreamEvent::BatchStarted(e) => {
                        if step != Step::Start {
                            continue;
                        }

                        let hash = sha256::Hash::hash(intent_id.as_bytes());
                        let hash = hash.as_byte_array().to_vec().to_lower_hex_string();

                        if e.intent_id_hashes.iter().any(|h| h == &hash) {
                            timeout_op(
                                self.inner.timeout,
                                self.network_client()
                                    .confirm_registration(intent_id.clone()),
                            )
                            .await
                            .context("failed to confirm intent registration")??;

                            tracing::info!(batch_id = e.id, intent_id, "Intent ID found for batch");

                            batch_id = Some(e.id);

                            step = Step::BatchStarted;

                            batch_expiry = Some(e.batch_expiry);
                        } else {
                            tracing::debug!(
                                batch_id = e.id,
                                intent_id,
                                "Intent ID not found for batch"
                            );
                        }
                    }
                    StreamEvent::TreeTx(e) => {
                        if step != Step::BatchStarted && step != Step::BatchSigningStarted {
                            continue;
                        }

                        match e.batch_tree_event_type {
                            BatchTreeEventType::Vtxo => {
                                match &mut vtxo_batch_tree_graph_chunks {
                                    Some(vtxo_batch_tree_graph_chunks) => {
                                        tracing::debug!("Got new VTXO batch-tree graph chunk");

                                        vtxo_batch_tree_graph_chunks.push(e.tx_graph_chunk)
                                    }
                                    None => {
                                        return Err(Error::ark_server(
                                            "received unexpected VTXO batch-tree graph chunk",
                                        ));
                                    }
                                };
                            }
                            BatchTreeEventType::Connector => {
                                match connectors_graph_chunks {
                                    Some(ref mut connectors_graph_chunks) => {
                                        tracing::debug!("Got new connectors graph chunk");

                                        connectors_graph_chunks.push(e.tx_graph_chunk)
                                    }
                                    None => {
                                        return Err(Error::ark_server(
                                            "received unexpected connectors graph chunk",
                                        ));
                                    }
                                };
                            }
                        }
                    }
                    StreamEvent::TreeSignature(e) => {
                        if step != Step::BatchSigningStarted {
                            continue;
                        }

                        match e.batch_tree_event_type {
                            BatchTreeEventType::Vtxo => {
                                match vtxo_batch_tree_graph {
                                    Some(ref mut vtxo_batch_tree_graph) => {
                                        vtxo_batch_tree_graph.apply(|graph| {
                                            if graph.root().unsigned_tx.compute_txid() != e.txid {
                                                Ok(true)
                                            } else {
                                                graph.set_signature(e.signature);

                                                Ok(false)
                                            }
                                        })?;
                                    }
                                    None => {
                                        return Err(Error::ark_server(
                                            "received batch-tree signature without transaction graph",
                                        ));
                                    }
                                };
                            }
                            BatchTreeEventType::Connector => {
                                return Err(Error::ark_server(
                                    "received batch-tree signature for connector tree",
                                ));
                            }
                        }
                    }
                    StreamEvent::TreeSigningStarted(e) => {
                        if step != Step::BatchStarted {
                            continue;
                        }

                        let chunks = vtxo_batch_tree_graph_chunks.take().ok_or(Error::ark_server(
                            "received batch-tree signing started event without VTXO batch-tree graph chunks",
                        ))?;
                        vtxo_batch_tree_graph =
                            Some(TxGraph::new(chunks).map_err(Error::from).context(
                                "failed to build VTXO batch-tree graph before generating nonces",
                            )?);

                        tracing::info!(batch_id = e.id, "Batch signing started");

                        for own_cosigner_pk in own_cosigner_pks.iter() {
                            if !&e.cosigners_pubkeys.iter().any(|p| p == own_cosigner_pk) {
                                return Err(Error::ark_server(format!(
                                    "own cosigner PK is not present in cosigner PKs: {own_cosigner_pk}"
                                )));
                            }
                        }

                        let mut our_nonce_tree_map = HashMap::new();
                        for own_cosigner_kp in own_cosigner_kps {
                            let own_cosigner_pk = own_cosigner_kp.public_key();
                            let nonce_tree = generate_nonce_tree(
                                rng,
                                vtxo_batch_tree_graph
                                    .as_ref()
                                    .expect("VTXO batch-tree graph"),
                                own_cosigner_pk,
                                &e.unsigned_commitment_tx,
                            )
                            .map_err(Error::from)
                            .context("failed to generate VTXO nonce tree")?;

                            tracing::info!(
                                cosigner_pk = %own_cosigner_pk,
                                "Submitting nonce tree for cosigner PK"
                            );

                            network_client
                                .submit_tree_nonces(
                                    &e.id,
                                    own_cosigner_pk,
                                    nonce_tree.to_nonce_pks(),
                                )
                                .await
                                .map_err(Error::ark_server)
                                .context("failed to submit VTXO nonce tree")?;

                            our_nonce_tree_map.insert(own_cosigner_kp, nonce_tree);
                        }

                        unsigned_commitment_tx = Some(e.unsigned_commitment_tx);
                        our_nonce_trees = Some(our_nonce_tree_map);

                        step = step.next();
                    }
                    StreamEvent::TreeNonces(e) => {
                        if step != Step::BatchSigningStarted {
                            continue;
                        }

                        let tree_tx_nonce_pks = e.nonces;

                        let cosigner_pk = match tree_tx_nonce_pks.0.iter().find(|(pk, _)| {
                            own_cosigner_pks
                                .iter()
                                .any(|p| &&p.x_only_public_key().0 == pk)
                        }) {
                            Some((pk, _)) => *pk,
                            None => {
                                tracing::debug!(
                                    batch_id = e.id,
                                    txid = %e.txid,
                                    "Received irrelevant TreeNonces event"
                                );

                                continue;
                            }
                        };

                        tracing::debug!(
                            batch_id = e.id,
                            txid = %e.txid,
                            %cosigner_pk,
                            "Received TreeNonces event"
                        );

                        let agg_nonce_pk = aggregate_nonces(tree_tx_nonce_pks);

                        agg_nonce_pks.insert(e.txid, agg_nonce_pk);

                        if vtxo_batch_tree_graph.is_none() {
                            let chunks = vtxo_batch_tree_graph_chunks.take().ok_or(Error::ark_server(
                                "received batch-tree nonces event without VTXO batch-tree graph chunks",
                            ))?;
                            vtxo_batch_tree_graph = Some(
                                TxGraph::new(chunks)
                                    .map_err(Error::from)
                                    .context("failed to build VTXO batch-tree graph before batch-tree signing")?,
                            );
                        }
                        let vtxo_batch_tree_graph_ref =
                            vtxo_batch_tree_graph.as_ref().expect("just populated");

                        if agg_nonce_pks.len() == vtxo_batch_tree_graph_ref.nb_of_nodes() {
                            let cosigner_kp = own_cosigner_kps
                                .iter()
                                .find(|kp| kp.public_key().x_only_public_key().0 == cosigner_pk)
                                .ok_or_else(|| {
                                    Error::ad_hoc("no cosigner keypair to sign for own PK")
                                })?;

                            let our_nonce_trees = our_nonce_trees.as_mut().ok_or(
                                Error::ark_server("missing nonce trees during batch protocol"),
                            )?;

                            let our_nonce_tree =
                                our_nonce_trees
                                    .get_mut(cosigner_kp)
                                    .ok_or(Error::ark_server(
                                        "missing nonce tree during batch protocol",
                                    ))?;

                            let unsigned_commitment_tx = unsigned_commitment_tx
                                .as_ref()
                                .ok_or_else(|| Error::ad_hoc("missing commitment TX"))?;

                            let batch_expiry = batch_expiry
                                .ok_or_else(|| Error::ad_hoc("missing batch expiry"))?;

                            let mut partial_sig_tree = PartialSigTree::default();
                            for (txid, _) in vtxo_batch_tree_graph_ref.as_map() {
                                let agg_nonce_pk = agg_nonce_pks.get(&txid).ok_or_else(|| {
                                    Error::ad_hoc(format!(
                                        "missing aggregated nonce PK for TX {txid}"
                                    ))
                                })?;

                                let sigs = sign_batch_tree_tx(
                                    txid,
                                    batch_expiry,
                                    ark_forfeit_pk,
                                    cosigner_kp,
                                    *agg_nonce_pk,
                                    vtxo_batch_tree_graph_ref,
                                    unsigned_commitment_tx,
                                    our_nonce_tree,
                                )
                                .map_err(Error::from)
                                .context("failed to sign VTXO batch-tree transactions")?;

                                partial_sig_tree.0.extend(sigs.0);
                            }

                            network_client
                                .submit_tree_signatures(
                                    &e.id,
                                    cosigner_kp.public_key(),
                                    partial_sig_tree,
                                )
                                .await
                                .map_err(Error::ark_server)
                                .context("failed to submit VTXO batch-tree signatures")?;
                        }
                    }
                    StreamEvent::TreeNoncesAggregated(e) => {
                        tracing::debug!(batch_id = e.id, "Batch combined nonces generated");
                    }
                    StreamEvent::BatchFinalization(e) => {
                        if step != Step::BatchSigningStarted {
                            continue;
                        }

                        tracing::debug!(
                            commitment_txid = %e.commitment_tx.unsigned_tx.compute_txid(),
                            "Batch finalization started (delegate)"
                        );

                        let chunks = connectors_graph_chunks.take().ok_or(Error::ark_server(
                            "received batch finalization event without connectors",
                        ))?;

                        if chunks.is_empty() {
                            tracing::debug!(batch_id = e.id, "No delegated forfeit transactions");
                        } else {
                            let connectors_graph = TxGraph::new(chunks)
                                .map_err(Error::from)
                                .context(
                                "failed to build connectors graph before completing forfeit TXs",
                            )?;

                            tracing::debug!(
                                batch_id = e.id,
                                "Completing delegated forfeit transactions"
                            );

                            let signed_forfeit_psbts = complete_delegate_forfeit_txs(
                                &delegate.forfeit_psbts,
                                &connectors_graph.leaves(),
                            )?;

                            network_client
                                .submit_signed_forfeit_txs(signed_forfeit_psbts, None)
                                .await?;
                        }

                        step = step.next();
                    }
                    StreamEvent::BatchFinalized(e) => {
                        if step != Step::Finalized {
                            continue;
                        }

                        let commitment_txid = e.commitment_txid;

                        tracing::info!(batch_id = e.id, %commitment_txid, "Delegated batch finalized");

                        return Ok(commitment_txid);
                    }
                    StreamEvent::BatchFailed(ref e) => {
                        if Some(&e.id) == batch_id.as_ref() {
                            return Err(Error::ark_server(format!(
                                "batch failed {}: {}",
                                e.id, e.reason
                            )));
                        }

                        tracing::debug!("Unrelated batch failed: {e:?}");
                    }
                    StreamEvent::Heartbeat => {}
                    StreamEvent::StreamStarted(_) => {}
                },
                Some(Err(e)) => {
                    tracing::error!("Got error from event stream");

                    return Err(Error::ark_server(e));
                }
                None => {
                    return Err(Error::ark_server("dropped batch event stream"));
                }
            }
        }
    }

    /// Get all the [`batch::OnChainInput`]s and [`batch::VtxoInput`]s that can be used to join an
    /// upcoming batch.
    pub(crate) async fn fetch_commitment_transaction_inputs(
        &self,
        server_info: &server::Info,
        now: i64,
    ) -> Result<(Vec<batch::OnChainInput>, Vec<intent::Input>, Amount), Error> {
        let now = u64::try_from(now).map_err(|_| Error::ad_hoc("negative timestamp"))?;

        // Get all known boarding outputs.
        let boarding_outputs = self.boarding_outputs()?;

        let mut boarding_inputs: Vec<batch::OnChainInput> = Vec::new();
        let mut total_amount = Amount::ZERO;

        // To track unique outpoints and prevent duplicates
        let mut seen_outpoints = HashSet::new();

        // Find outpoints for each boarding output.
        for boarding_output in boarding_outputs {
            let outpoints = timeout_op(
                self.inner.timeout,
                self.blockchain().find_outpoints(boarding_output.address()),
            )
            .await
            .context("failed to find outpoints")??;

            for o in outpoints.iter() {
                if let ExplorerUtxo {
                    outpoint,
                    amount,
                    confirmation_blocktime: Some(confirmation_blocktime),
                    confirmations,
                    is_spent: false,
                } = o
                {
                    // Check for duplicate outpoints
                    if seen_outpoints.contains(outpoint) {
                        continue;
                    }

                    // Skip boarding outputs whose server key is past its cooperative-sign
                    // cutoff — the operator won't co-sign the old key's forfeit path.
                    // These must be recovered via unilateral exit (send_on_chain).
                    if server_info
                        .signer_requires_recovery_at(boarding_output.server_pk(), now as i64)
                    {
                        continue;
                    }

                    // Only include confirmed boarding outputs with an _inactive_ exit path.
                    if !boarding_output.can_be_claimed_unilaterally_by_owner(
                        std::time::Duration::from_secs(now),
                        std::time::Duration::from_secs(*confirmation_blocktime),
                        *confirmations,
                    ) {
                        // Mark this outpoint as seen
                        seen_outpoints.insert(*outpoint);

                        let script_pubkey = boarding_output.script_pubkey();
                        let tapscripts = boarding_output.tapscripts();
                        let spend_selection =
                            boarding_output.spend_selection(SpendPathKind::Forfeit)?;

                        boarding_inputs.push(batch::OnChainInput::new_with_spend_selection(
                            boarding_output.exit_delay(),
                            script_pubkey,
                            tapscripts,
                            spend_selection,
                            boarding_output.owner_pk(),
                            *amount,
                            *outpoint,
                        ));
                        total_amount += *amount;
                    }
                }
            }
        }

        let vtxo_list = self
            .list_vtxos_with_server_info(server_info, Some(GetVtxosRequestFilter::Renewable))
            .await?;
        // Reuse the caller-supplied timestamp (not a fresh wall-clock) so the VTXO cutoff filter
        // below is evaluated against the same instant as the boarding filter above, and so a
        // test-injected `now` deterministically controls both.
        let settleable_vtxos: Vec<_> = vtxo_list
            .batch_settleable_at(server_info, now as i64)
            .collect();

        total_amount += settleable_vtxos
            .iter()
            .fold(Amount::ZERO, |acc, entry| acc + entry.vtxo().amount);

        let vtxo_inputs = settleable_vtxos
            .into_iter()
            .map(intent_input_from_annotated_vtxo)
            .collect::<Result<Vec<_>, Error>>()?;

        Ok((boarding_inputs, vtxo_inputs, total_amount))
    }

    /// Prepare an intent for batch registration or fee estimation.
    ///
    /// This creates a signed intent PSBT along with all the data needed to participate
    /// in the batch protocol.
    pub(crate) fn prepare_intent<R>(
        &self,
        rng: &mut R,
        onchain_inputs: Vec<batch::OnChainInput>,
        vtxo_inputs: Vec<intent::Input>,
        output_type: BatchOutputType,
        intent_kind: PrepareIntentKind,
        dust: Amount,
    ) -> Result<PreparedIntent, Error>
    where
        R: Rng + CryptoRng,
    {
        if onchain_inputs.is_empty() && vtxo_inputs.is_empty() {
            return Err(Error::ad_hoc("cannot prepare intent without inputs"));
        }

        // Generate an (ephemeral) cosigner keypair.
        let cosigner_keypair = Keypair::new(self.secp(), rng);

        let vtxo_input_outpoints = vtxo_inputs.iter().map(|i| i.outpoint()).collect::<Vec<_>>();

        let inputs = {
            let boarding_inputs = onchain_inputs.clone().into_iter().map(|o| {
                intent::Input::new(
                    o.outpoint(),
                    o.sequence(),
                    None,
                    TxOut {
                        value: o.amount(),
                        script_pubkey: o.script_pubkey().clone(),
                    },
                    o.tapscripts().to_vec(),
                    o.spend_info().clone(),
                    true,
                    false,
                    Vec::new(),
                )
            });

            boarding_inputs
                .chain(vtxo_inputs.clone())
                .collect::<Vec<_>>()
        };

        let mut outputs = vec![];

        match output_type {
            BatchOutputType::Board {
                to_address,
                to_amount,
            } => {
                if to_amount < dust {
                    return Err(Error::ad_hoc(format!(
                        "cannot settle into sub-dust VTXO: {to_amount} < {dust}"
                    )));
                }

                outputs.push(intent::Output::Offchain(TxOut {
                    value: to_amount,
                    script_pubkey: to_address.to_p2tr_script_pubkey(),
                }));
            }
            BatchOutputType::OffBoard {
                to_address,
                to_amount,
                change_amount,
                ..
            } if change_amount == Amount::ZERO => {
                outputs.push(intent::Output::Onchain(TxOut {
                    value: to_amount,
                    script_pubkey: to_address.script_pubkey(),
                }));
            }
            BatchOutputType::OffBoard {
                to_address,
                to_amount,
                change_address,
                change_amount,
            } => {
                if change_amount < dust {
                    return Err(Error::ad_hoc(format!(
                        "cannot settle with sub-dust change VTXO: {change_amount} < {dust}"
                    )));
                }

                outputs.push(intent::Output::Onchain(TxOut {
                    value: to_amount,
                    script_pubkey: to_address.script_pubkey(),
                }));

                outputs.push(intent::Output::Offchain(TxOut {
                    value: change_amount,
                    script_pubkey: change_address.to_p2tr_script_pubkey(),
                }));
            }
        }

        let cosigner_pk = cosigner_keypair.public_key();

        let now =
            u64::try_from(crate::utils::unix_now().context("failed to compute now timestamp")?)
                .map_err(|_| Error::ad_hoc("unix timestamp overflow"))?;
        let expire_at = now + (2 * 60);

        if let Some(packet) = create_asset_preservation_packet(&inputs, &outputs)? {
            outputs.push(intent::Output::AssetPacket(packet.to_txout()));
        }

        let mut onchain_output_indexes = Vec::new();
        for (i, output) in outputs.iter().enumerate() {
            if matches!(output, intent::Output::Onchain(_)) {
                onchain_output_indexes.push(i);
            }
        }

        let message = match intent_kind {
            PrepareIntentKind::EstimateFee => intent::IntentMessage::EstimateIntentFee {
                onchain_output_indexes,
                valid_at: now,
                expire_at,
                own_cosigner_pks: vec![cosigner_pk],
            },
            PrepareIntentKind::Register => intent::IntentMessage::Register {
                onchain_output_indexes,
                valid_at: now,
                expire_at,
                own_cosigner_pks: vec![cosigner_pk],
            },
        };

        let intent = self.sign_intent(&onchain_inputs, inputs, outputs.clone(), message)?;

        Ok(PreparedIntent {
            intent,
            cosigner_keypair,
            vtxo_input_outpoints,
            outputs,
            onchain_inputs,
            vtxo_inputs,
        })
    }

    /// Build and sign the proof of an intent over `inputs`: every VTXO input is signed by the
    /// keys this client holds for it, every boarding input (`onchain_inputs`) by its owner key.
    fn sign_intent(
        &self,
        onchain_inputs: &[batch::OnChainInput],
        inputs: Vec<intent::Input>,
        outputs: Vec<intent::Output>,
        message: intent::IntentMessage,
    ) -> Result<intent::Intent, Error> {
        let secp = Secp256k1::new();

        let sign_for_vtxo_fn =
            |input: &mut psbt::Input,
             msg: secp256k1::Message|
             -> Result<Vec<(schnorr::Signature, XOnlyPublicKey)>, ark_core::Error> {
                match &input.witness_script {
                    None => Err(ark_core::Error::ad_hoc(
                        "Missing witness script in psbt::Input when signing intent",
                    )),
                    Some(script) => {
                        let pks = extract_checksig_pubkeys(script);
                        let mut res = vec![];
                        for pk in pks {
                            if let Ok(keypair) = self.keypair_by_pk(&pk) {
                                let sig = secp.sign_schnorr_no_aux_rand(&msg, &keypair);
                                res.push((sig, keypair.public_key().into()))
                            }
                        }
                        Ok(res)
                    }
                }
            };

        let sign_for_onchain_fn =
            |input: &mut psbt::Input,
             msg: secp256k1::Message|
             -> Result<(schnorr::Signature, XOnlyPublicKey), ark_core::Error> {
                let onchain_input = onchain_inputs
                    .iter()
                    .find(|o| {
                        Some(o.script_pubkey().clone())
                            == input.witness_utxo.clone().map(|w| w.script_pubkey)
                    })
                    .ok_or_else(|| {
                        ark_core::Error::ad_hoc(
                            "could not find signing key for onchain input: {input:?}",
                        )
                    })?;

                let owner_pk = onchain_input.owner_pk();
                let sig = self
                    .sign_for_pk(&owner_pk, &msg)
                    .map_err(|e| ark_core::Error::ad_hoc(e.to_string()))?;

                Ok((sig, owner_pk))
            };

        let intent = intent::make_intent(
            sign_for_vtxo_fn,
            sign_for_onchain_fn,
            inputs,
            outputs,
            message,
        )?;

        Ok(intent)
    }

    /// Delete the intents queued at the Ark server that spend any of `outpoints`, VTXOs of this
    /// wallet.
    ///
    /// An intent that is registered but never joins a batch (the client gave up waiting, or
    /// crashed) stays queued at the server and keeps its inputs locked: every later intent
    /// spending one of them is rejected as a duplicate. Only the owner of an input can register
    /// an intent for it, so any intent holding these inputs is this wallet's own.
    ///
    /// The server matches queued intents by their VTXO inputs only, so an intent holding just
    /// boarding outputs is not found. An abandoned intent is not dropped either: every batch takes
    /// it, gets no confirmation and queues it again. While a batch holds it, it is not queued and
    /// cannot be deleted, so this retries for about one batch period before giving up.
    pub async fn delete_intents(&self, outpoints: &[OutPoint]) -> Result<(), Error> {
        let server_info = self.server_info().await?;
        let (boarding_inputs, vtxo_inputs, _) = self
            .fetch_commitment_transaction_inputs(&server_info, crate::utils::unix_now()?)
            .await?;

        let onchain_inputs: Vec<_> = boarding_inputs
            .into_iter()
            .filter(|input| outpoints.contains(&input.outpoint()))
            .collect();
        let vtxo_inputs: Vec<_> = vtxo_inputs
            .into_iter()
            .filter(|input| outpoints.contains(&input.outpoint()))
            .collect();

        self.delete_intents_for(&onchain_inputs, vtxo_inputs, DELETE_INTENT_ATTEMPTS)
            .await
    }

    /// Delete the intents queued at the Ark server that spend any of these inputs, trying up to
    /// `max_attempts` times while no queued intent matches.
    async fn delete_intents_for(
        &self,
        onchain_inputs: &[batch::OnChainInput],
        vtxo_inputs: Vec<intent::Input>,
        max_attempts: u32,
    ) -> Result<(), Error> {
        // The server matches queued intents by their VTXO inputs only.
        if vtxo_inputs.is_empty() {
            return Err(Error::ad_hoc(
                "no VTXO inputs of this wallet to delete intents for",
            ));
        }

        let inputs = onchain_inputs
            .iter()
            .map(|o| {
                intent::Input::new(
                    o.outpoint(),
                    o.sequence(),
                    None,
                    TxOut {
                        value: o.amount(),
                        script_pubkey: o.script_pubkey().clone(),
                    },
                    o.tapscripts().to_vec(),
                    o.spend_info().clone(),
                    true,
                    false,
                    Vec::new(),
                )
            })
            .chain(vtxo_inputs)
            .collect::<Vec<_>>();

        let now = crate::utils::unix_now()?;
        let now = u64::try_from(now).map_err(|_| Error::ad_hoc("negative timestamp"))?;
        let message = intent::IntentMessage::Delete {
            expire_at: now + (2 * 60),
        };

        let proof = self.sign_intent(onchain_inputs, inputs, Vec::new(), message)?;

        let mut attempt = 1;
        loop {
            let result = timeout_op(
                self.inner.timeout,
                self.network_client().delete_intent(proof.clone()),
            )
            .await
            .context("failed to delete intent")?;
            match result {
                Ok(()) => break,
                // Taken into a running batch; it is queued again once that batch fails.
                Err(e)
                    if e.to_string().contains(NO_MATCHING_INTENT_ERROR)
                        && attempt < max_attempts =>
                {
                    tracing::debug!(attempt, "No queued intent to delete yet; retrying");
                    attempt += 1;
                    sleep(DELETE_INTENT_RETRY_DELAY).await;
                }
                Err(e) => return Err(e.into()),
            }
        }

        Ok(())
    }

    /// Delete a registered intent by the outpoints the wallet proved.
    ///
    /// Boarding-only intents cannot be matched by arkd (`deleteIntent` looks at VTXO inputs).
    pub async fn delete_registered_intent<R>(
        &self,
        _rng: &mut R,
        vtxo_outpoints: &[OutPoint],
        _boarding_outpoints: &[OutPoint],
    ) -> Result<(), Error>
    where
        R: Rng + CryptoRng,
    {
        if vtxo_outpoints.is_empty() {
            return Err(Error::ad_hoc(
                "no VTXO inputs of this wallet to delete intents for",
            ));
        }
        self.delete_intents(vtxo_outpoints).await
    }

    /// Collaborative exit that leaves spend-locked VTXOs out of the intent.
    pub async fn collaborative_redeem_excluding_vtxos<R>(
        &self,
        rng: &mut R,
        to_address: Address,
        to_amount: Amount,
        exclude_vtxos: &HashSet<OutPoint>,
    ) -> Result<JoinBatchOutcome, Error>
    where
        R: Rng + CryptoRng + Clone,
    {
        let PreparedOffboard {
            server_info,
            boarding_inputs,
            vtxo_inputs,
            to_address,
            change_address,
            settlement,
        } = self
            .prepare_offboard_excluding_vtxos(to_address, to_amount, exclude_vtxos)
            .await?;
        self.join_next_batch(
            &mut rng.clone(),
            &server_info,
            boarding_inputs,
            vtxo_inputs,
            BatchOutputType::OffBoard {
                to_address,
                to_amount: settlement.onchain_amount,
                change_address,
                change_amount: settlement.change_amount,
            },
            true,
        )
        .await
    }

    /// Fee quote for [`Self::collaborative_redeem_excluding_vtxos`].
    ///
    /// `settlement.reserved_fee` is the gap [`Self::join_next_batch`] will reserve. The operator
    /// `EstimateIntentFee` check still runs at register time.
    pub async fn quote_collaborative_redeem_excluding_vtxos<R>(
        &self,
        _rng: &mut R,
        to_address: Address,
        to_amount: Amount,
        exclude_vtxos: &HashSet<OutPoint>,
    ) -> Result<CollaborativeRedeemQuote, Error>
    where
        R: Rng + CryptoRng + Clone,
    {
        let prepared = self
            .prepare_offboard_excluding_vtxos(to_address, to_amount, exclude_vtxos)
            .await?;
        Ok(CollaborativeRedeemQuote {
            settlement: prepared.settlement,
            fees: prepared.server_info.fees,
        })
    }

    /// Same reservation as [`Self::quote_collaborative_redeem_excluding_vtxos`], for an explicit
    /// VTXO selection and no boarding inputs.
    pub(crate) async fn prepare_offboard_vtxo_selection(
        &self,
        input_vtxos: impl IntoIterator<Item = OutPoint>,
        to_address: Address,
        requested_onchain: Amount,
    ) -> Result<PreparedVtxoSelectionOffboard, Error> {
        let server_info = self.server_info().await?;
        let (change_address, _) = self.get_offchain_address_with_server_info(&server_info)?;
        let vtxo_inputs = self
            .selected_batch_settleable_vtxo_inputs(&server_info, input_vtxos)
            .await?;
        if vtxo_inputs.is_empty() {
            return Err(Error::ad_hoc("no matching VTXO outpoints found"));
        }
        let total_input_amount = vtxo_inputs
            .iter()
            .fold(Amount::ZERO, |acc, input| acc + input.amount());
        let onchain_script = to_address.script_pubkey().to_string();
        let change_script = change_address.to_p2tr_script_pubkey().to_string();
        let settlement = self.reserved_offboard_settlement(OffboardReservation {
            boarding_inputs: &[],
            vtxo_inputs: &vtxo_inputs,
            total: total_input_amount,
            requested_onchain,
            dust: server_info.dust,
            onchain_script: &onchain_script,
            change_script: &change_script,
        })?;
        Ok(PreparedVtxoSelectionOffboard {
            server_info,
            vtxo_inputs,
            to_address,
            change_address,
            settlement,
        })
    }

    /// What [`Self::join_next_batch`] will reserve for this off-board shape.
    fn reserved_offboard_settlement(
        &self,
        reservation: OffboardReservation<'_>,
    ) -> Result<OffboardSettlement, Error> {
        plan_offboard_settlement(
            reservation.total,
            reservation.requested_onchain,
            reservation.dust,
            |onchain_amount, change_amount| {
                self.eval_offboard_intent_fee(
                    reservation.boarding_inputs,
                    reservation.vtxo_inputs,
                    reservation.onchain_script,
                    onchain_amount,
                    reservation.change_script,
                    change_amount,
                )
            },
        )
        .map_err(offboard_plan_error)
    }

    async fn prepare_offboard_excluding_vtxos(
        &self,
        to_address: Address,
        requested_onchain: Amount,
        exclude_vtxos: &HashSet<OutPoint>,
    ) -> Result<PreparedOffboard, Error> {
        let server_info = self.server_info().await?;
        let (change_address, _) = self.get_offchain_address_with_server_info(&server_info)?;
        let (fetched_boarding_inputs, mut vtxo_inputs, fetched_total) = self
            .fetch_commitment_transaction_inputs(&server_info, crate::utils::unix_now()?)
            .await?;
        let (boarding_inputs, mut total_amount) =
            offboard_inputs_without_boarding(fetched_boarding_inputs, fetched_total);
        let excluded_amount = vtxo_inputs
            .iter()
            .filter(|input| exclude_vtxos.contains(&input.outpoint()))
            .fold(Amount::ZERO, |acc, input| acc + input.amount());
        vtxo_inputs.retain(|input| !exclude_vtxos.contains(&input.outpoint()));
        total_amount = total_amount
            .checked_sub(excluded_amount)
            .unwrap_or(Amount::ZERO);
        let onchain_script = to_address.script_pubkey().to_string();
        let change_script = change_address.to_p2tr_script_pubkey().to_string();
        let settlement = self.reserved_offboard_settlement(OffboardReservation {
            boarding_inputs: &boarding_inputs,
            vtxo_inputs: &vtxo_inputs,
            total: total_amount,
            requested_onchain,
            dust: server_info.dust,
            onchain_script: &onchain_script,
            change_script: &change_script,
        })?;
        Ok(PreparedOffboard {
            server_info,
            boarding_inputs,
            vtxo_inputs,
            to_address,
            change_address,
            settlement,
        })
    }

    /// Ask arkd what this batch shape costs, and refuse to register when the reserved
    /// gap is smaller than that quote. Local CEL is the quote the UI shows; this is the
    /// operator's clock and indexer expiry.
    async fn confirm_operator_intent_fee<R>(
        &self,
        rng: &mut R,
        server_info: &server::Info,
        prepared: &PreparedIntent,
        onchain_inputs: Vec<batch::OnChainInput>,
        vtxo_inputs: Vec<intent::Input>,
        output_type: BatchOutputType,
    ) -> Result<(), Error>
    where
        R: Rng + CryptoRng,
    {
        let reserved = reserved_intent_fee(
            &prepared.onchain_inputs,
            &prepared.vtxo_inputs,
            &prepared.outputs,
        );
        let estimate = self.prepare_intent(
            rng,
            onchain_inputs,
            vtxo_inputs,
            output_type,
            PrepareIntentKind::EstimateFee,
            server_info.dust,
        )?;
        let operator_fee = timeout_op(
            self.inner.timeout,
            self.network_client().estimate_fees(estimate.intent),
        )
        .await
        .context("failed to confirm intent fee with the operator")??;
        if reserved_fee_covers_operator_quote(reserved, operator_fee) {
            return Ok(());
        }
        Err(Error::ad_hoc(format!(
            "operator intent fee {operator_fee} exceeds the reserved gap {reserved}"
        )))
    }

    pub(crate) async fn join_next_batch<R>(
        &self,
        rng: &mut R,
        server_info: &server::Info,
        onchain_inputs: Vec<batch::OnChainInput>,
        vtxo_inputs: Vec<intent::Input>,
        output_type: BatchOutputType,
        persist_waiting: bool,
    ) -> Result<JoinBatchOutcome, Error>
    where
        R: Rng + CryptoRng,
    {
        let estimate_onchain_inputs = onchain_inputs.clone();
        let estimate_vtxo_inputs = vtxo_inputs.clone();
        let estimate_output_type = output_type.clone();
        let prepared = self.prepare_intent(
            rng,
            onchain_inputs,
            vtxo_inputs,
            output_type,
            PrepareIntentKind::Register,
            server_info.dust,
        )?;
        self.confirm_operator_intent_fee(
            rng,
            server_info,
            &prepared,
            estimate_onchain_inputs,
            estimate_vtxo_inputs,
            estimate_output_type,
        )
        .await?;

        let PreparedIntent {
            intent,
            cosigner_keypair,
            vtxo_input_outpoints,
            outputs,
            onchain_inputs,
            vtxo_inputs,
        } = prepared;

        let onchain_input_outpoints = onchain_inputs
            .iter()
            .map(|i| i.outpoint())
            .collect::<Vec<_>>();

        let own_cosigner_kps = [cosigner_keypair];
        let own_cosigner_pks = own_cosigner_kps
            .iter()
            .map(|k| k.public_key())
            .collect::<Vec<_>>();

        let secp = Secp256k1::new();

        let mut step = Step::Start;

        // Kept to delete this intent again if the batch does not complete.
        let cleanup_onchain_inputs = onchain_inputs.clone();
        let cleanup_vtxo_inputs = vtxo_inputs.clone();

        let intent_id = match timeout_op(
            self.inner.timeout,
            self.network_client().register_intent(intent.clone()),
        )
        .await
        .context("failed to register intent")?
        {
            Ok(intent_id) => intent_id,
            // An input is held by an intent from an earlier attempt; only this wallet can have
            // registered it. If that intent is still queued, delete it. If a running batch took
            // it, no delete can reach it: arkd v0.9.25+ never queues it again, and frees its
            // inputs once that batch fails. Either way, retry the registration until it goes
            // through.
            Err(e) if e.to_string().contains(DUPLICATED_INPUT_ERROR) => {
                tracing::warn!(
                    error = %e,
                    "An input of this intent is held by a stale intent; deleting it and retrying"
                );
                let mut attempt = 1;
                loop {
                    match self
                        .delete_intents_for(&cleanup_onchain_inputs, cleanup_vtxo_inputs.clone(), 1)
                        .await
                    {
                        Ok(()) => {}
                        Err(e) if e.to_string().contains(NO_MATCHING_INTENT_ERROR) => {
                            tracing::debug!(
                                attempt,
                                "Stale intent is not queued; a batch holds it"
                            );
                        }
                        Err(e) => {
                            return Err(e)
                                .context("failed to delete the stale intent holding our inputs");
                        }
                    }

                    match timeout_op(
                        self.inner.timeout,
                        self.network_client().register_intent(intent.clone()),
                    )
                    .await
                    .context("failed to register intent")?
                    {
                        Ok(intent_id) => break intent_id,
                        Err(e)
                            if e.to_string().contains(DUPLICATED_INPUT_ERROR)
                                && attempt < DELETE_INTENT_ATTEMPTS =>
                        {
                            attempt += 1;
                            sleep(DELETE_INTENT_RETRY_DELAY).await;
                        }
                        Err(e) => {
                            return Err(Error::from(e))
                                .context("inputs still held by a stale intent");
                        }
                    }
                }
            }
            Err(e) => return Err(e.into()),
        };

        let waiting_intent = RegisteredBatchIntent {
            intent_id: intent_id.clone(),
            onchain_outpoints: onchain_input_outpoints.clone(),
            vtxo_outpoints: vtxo_input_outpoints.clone(),
        };
        if let Err(error) = notify_intent_registered(&waiting_intent).await {
            tracing::warn!(
                intent_id = %waiting_intent.intent_id,
                ?error,
                "intent registered hook failed"
            );
        }
        let _in_flight = BatchJoinInFlightGuard::acquire();

        let outcome: Result<Txid, Error> = async {
        tracing::debug!(
            intent_id,
            ?onchain_input_outpoints,
            ?vtxo_input_outpoints,
            ?outputs,
            "Registered intent for batch"
        );

        let network_client = self.network_client();

        let mut batch_id: Option<String> = None;

        let topics = vtxo_input_outpoints
            .iter()
            .map(ToString::to_string)
            .chain(
                own_cosigner_pks
                    .iter()
                    .map(|pk| pk.serialize().to_lower_hex_string()),
            )
            .collect();

        let mut stream = network_client.get_event_stream(topics).await?;

        let (ark_forfeit_pk, _) = server_info.forfeit_pk.x_only_public_key();

        let mut unsigned_commitment_tx = None;

        let mut vtxo_batch_tree_graph_chunks = Some(Vec::new());
        let mut vtxo_batch_tree_graph: Option<TxGraph> = None;

        let mut connectors_graph_chunks = Some(Vec::new());
        let mut batch_expiry = None;

        let mut agg_nonce_pks = HashMap::new();

        let mut our_nonce_trees: Option<HashMap<Keypair, NonceKps>> = None;
        loop {
            if is_batch_join_aborted() {
                return Err(Error::ad_hoc(BATCH_JOIN_ABORTED_MESSAGE));
            }
            match timeout_op(BATCH_EVENT_TIMEOUT, stream.next())
                .await
                .context("timed out waiting for batch event")?
            {
                Some(Ok(event)) => match event {
                    StreamEvent::BatchStarted(e) => {
                        if step != Step::Start {
                            continue;
                        }

                        let hash = sha256::Hash::hash(intent_id.as_bytes());
                        let hash = hash.as_byte_array().to_vec().to_lower_hex_string();

                        if e.intent_id_hashes.iter().any(|h| h == &hash) {
                            timeout_op(
                                self.inner.timeout,
                                self.network_client()
                                    .confirm_registration(intent_id.clone()),
                            )
                            .await
                            .context("failed to confirm intent registration")??;

                            tracing::info!(batch_id = e.id, intent_id, "Intent ID found for batch");

                            batch_id = Some(e.id);

                            // Depending on whether we are generating new VTXOs or not, we continue
                            // with a different step in the state machine.
                            step = match outputs
                                .iter()
                                .any(|o| matches!(o, intent::Output::Offchain(_)))
                            {
                                true => Step::BatchStarted,
                                false => Step::BatchSigningStarted,
                            };

                            batch_expiry = Some(e.batch_expiry);
                        } else {
                            tracing::debug!(
                                batch_id = e.id,
                                intent_id,
                                "Intent ID not found for batch"
                            );
                        }
                    }
                    StreamEvent::TreeTx(e) => {
                        if step != Step::BatchStarted && step != Step::BatchSigningStarted {
                            continue;
                        }

                        match e.batch_tree_event_type {
                            BatchTreeEventType::Vtxo => {
                                match &mut vtxo_batch_tree_graph_chunks {
                                    Some(vtxo_batch_tree_graph_chunks) => {
                                        tracing::debug!("Got new VTXO batch-tree graph chunk");

                                        vtxo_batch_tree_graph_chunks.push(e.tx_graph_chunk)
                                    }
                                    None => {
                                        return Err(Error::ark_server(
                                            "received unexpected VTXO batch-tree graph chunk",
                                        ));
                                    }
                                };
                            }
                            BatchTreeEventType::Connector => {
                                match connectors_graph_chunks {
                                    Some(ref mut connectors_graph_chunks) => {
                                        tracing::debug!("Got new connectors graph chunk");

                                        connectors_graph_chunks.push(e.tx_graph_chunk)
                                    }
                                    None => {
                                        return Err(Error::ark_server(
                                            "received unexpected connectors graph chunk",
                                        ));
                                    }
                                };
                            }
                        }
                    }
                    StreamEvent::TreeSignature(e) => {
                        if step != Step::BatchSigningStarted {
                            continue;
                        }

                        match e.batch_tree_event_type {
                            BatchTreeEventType::Vtxo => {
                                match vtxo_batch_tree_graph {
                                    Some(ref mut vtxo_batch_tree_graph) => {
                                        vtxo_batch_tree_graph.apply(|graph| {
                                            if graph.root().unsigned_tx.compute_txid() != e.txid {
                                                Ok(true)
                                            } else {
                                                graph.set_signature(e.signature);

                                                Ok(false)
                                            }
                                        })?;
                                    }
                                    None => {
                                        return Err(Error::ark_server(
                                            "received batch-tree signature without transaction graph",
                                        ));
                                    }
                                };
                            }
                            BatchTreeEventType::Connector => {
                                return Err(Error::ark_server(
                                    "received batch-tree signature for connector tree",
                                ));
                            }
                        }
                    }
                    StreamEvent::TreeSigningStarted(e) => {
                        if step != Step::BatchStarted {
                            continue;
                        }

                        let chunks = vtxo_batch_tree_graph_chunks.take().ok_or(Error::ark_server(
                            "received batch-tree signing started event without VTXO batch-tree graph chunks",
                        ))?;
                        vtxo_batch_tree_graph =
                            Some(TxGraph::new(chunks).map_err(Error::from).context(
                                "failed to build VTXO batch-tree graph before generating nonces",
                            )?);

                        tracing::info!(batch_id = e.id, "Batch signing started");

                        for own_cosigner_pk in own_cosigner_pks.iter() {
                            if !&e.cosigners_pubkeys.iter().any(|p| p == own_cosigner_pk) {
                                return Err(Error::ark_server(format!(
                                    "own cosigner PK is not present in cosigner PKs: {own_cosigner_pk}"
                                )));
                            }
                        }

                        // We generate and submit a nonce tree for every cosigner key we provide.
                        let mut our_nonce_tree_map = HashMap::new();
                        for own_cosigner_kp in own_cosigner_kps {
                            let own_cosigner_pk = own_cosigner_kp.public_key();
                            let nonce_tree = generate_nonce_tree(
                                rng,
                                vtxo_batch_tree_graph
                                    .as_ref()
                                    .expect("VTXO batch-tree graph"),
                                own_cosigner_pk,
                                &e.unsigned_commitment_tx,
                            )
                            .map_err(Error::from)
                            .context("failed to generate VTXO nonce tree")?;

                            tracing::info!(
                                cosigner_pk = %own_cosigner_pk,
                                "Submitting nonce tree for cosigner PK"
                            );

                            network_client
                                .submit_tree_nonces(
                                    &e.id,
                                    own_cosigner_pk,
                                    nonce_tree.to_nonce_pks(),
                                )
                                .await
                                .map_err(Error::ark_server)
                                .context("failed to submit VTXO nonce tree")?;

                            our_nonce_tree_map.insert(own_cosigner_kp, nonce_tree);
                        }

                        unsigned_commitment_tx = Some(e.unsigned_commitment_tx);
                        our_nonce_trees = Some(our_nonce_tree_map);

                        step = step.next();
                    }
                    StreamEvent::TreeNonces(e) => {
                        if step != Step::BatchSigningStarted {
                            continue;
                        }

                        let tree_tx_nonce_pks = e.nonces;

                        let cosigner_pk = match tree_tx_nonce_pks.0.iter().find(|(pk, _)| {
                            own_cosigner_pks
                                .iter()
                                .any(|p| &&p.x_only_public_key().0 == pk)
                        }) {
                            Some((pk, _)) => *pk,
                            None => {
                                tracing::debug!(
                                    batch_id = e.id,
                                    txid = %e.txid,
                                    "Received irrelevant TreeNonces event"
                                );

                                continue;
                            }
                        };

                        tracing::debug!(
                            batch_id = e.id,
                            txid = %e.txid,
                            %cosigner_pk,
                            "Received TreeNonces event"
                        );

                        let agg_nonce_pk = aggregate_nonces(tree_tx_nonce_pks);

                        agg_nonce_pks.insert(e.txid, agg_nonce_pk);

                        if vtxo_batch_tree_graph.is_none() {
                            let chunks = vtxo_batch_tree_graph_chunks.take().ok_or(Error::ark_server(
                                "received batch-tree nonces event without VTXO batch-tree graph chunks",
                            ))?;
                            vtxo_batch_tree_graph = Some(
                                TxGraph::new(chunks)
                                    .map_err(Error::from)
                                    .context("failed to build VTXO batch-tree graph before batch-tree signing")?,
                            );
                        }
                        let vtxo_batch_tree_graph_ref =
                            vtxo_batch_tree_graph.as_ref().expect("just populated");

                        // Once we collect an aggregated nonce per transaction in our VTXO
                        // batch-tree graph, we can sign and submit our partial signatures.
                        if agg_nonce_pks.len() == vtxo_batch_tree_graph_ref.nb_of_nodes() {
                            let cosigner_kp = own_cosigner_kps
                                .iter()
                                .find(|kp| kp.public_key().x_only_public_key().0 == cosigner_pk)
                                .ok_or_else(|| {
                                    Error::ad_hoc("no cosigner keypair to sign for own PK")
                                })?;

                            let our_nonce_trees = our_nonce_trees.as_mut().ok_or(
                                Error::ark_server("missing nonce trees during batch protocol"),
                            )?;

                            let our_nonce_tree =
                                our_nonce_trees
                                    .get_mut(cosigner_kp)
                                    .ok_or(Error::ark_server(
                                        "missing nonce tree during batch protocol",
                                    ))?;

                            let unsigned_commitment_tx = unsigned_commitment_tx
                                .as_ref()
                                .ok_or_else(|| Error::ad_hoc("missing commitment TX"))?;

                            let batch_expiry = batch_expiry
                                .ok_or_else(|| Error::ad_hoc("missing batch expiry"))?;

                            let mut partial_sig_tree = PartialSigTree::default();
                            for (txid, _) in vtxo_batch_tree_graph_ref.as_map() {
                                let agg_nonce_pk = agg_nonce_pks.get(&txid).ok_or_else(|| {
                                    Error::ad_hoc(format!(
                                        "missing aggregated nonce PK for TX {txid}"
                                    ))
                                })?;

                                let sigs = sign_batch_tree_tx(
                                    txid,
                                    batch_expiry,
                                    ark_forfeit_pk,
                                    cosigner_kp,
                                    *agg_nonce_pk,
                                    vtxo_batch_tree_graph_ref,
                                    unsigned_commitment_tx,
                                    our_nonce_tree,
                                )
                                .map_err(Error::from)
                                .context("failed to sign VTXO batch-tree transactions")?;

                                partial_sig_tree.0.extend(sigs.0);
                            }

                            network_client
                                .submit_tree_signatures(
                                    &e.id,
                                    cosigner_kp.public_key(),
                                    partial_sig_tree,
                                )
                                .await
                                .map_err(Error::ark_server)
                                .context("failed to submit VTXO batch-tree signatures")?;
                        }
                    }
                    StreamEvent::TreeNoncesAggregated(e) => {
                        tracing::debug!(batch_id = e.id, "Batch combined nonces generated");
                    }
                    StreamEvent::BatchFinalization(e) => {
                        if step != Step::BatchSigningStarted {
                            continue;
                        }

                        tracing::debug!(
                            commitment_txid = %e.commitment_tx.unsigned_tx.compute_txid(),
                            "Batch finalization started"
                        );

                        let signed_forfeit_psbts = if !vtxo_inputs.is_empty() {
                            let chunks =
                                connectors_graph_chunks.take().ok_or(Error::ark_server(
                                    "received batch finalization event without connectors",
                                ))?;

                            if chunks.is_empty() {
                                tracing::debug!(batch_id = e.id, "No forfeit transactions");

                                Vec::new()
                            } else {
                                let connectors_graph = TxGraph::new(chunks)
                                    .map_err(Error::from)
                                    .context(
                                    "failed to build connectors graph before signing forfeit TXs",
                                )?;

                                tracing::debug!(batch_id = e.id, "Batch finalization started");

                                create_and_sign_forfeit_txs(
                                    |input: &mut psbt::Input, msg: secp256k1::Message| match &input
                                    .witness_script
                                {
                                    None => Err(ark_core::Error::ad_hoc(
                                        "Missing witness script in psbt::Input when signing forfeit",
                                    )),
                                    Some(script) => {
                                        let pks = extract_checksig_pubkeys(script);
                                        let mut res = vec![];
                                        for pk in pks {
                                            if let Ok(keypair) =
                                            self.keypair_by_pk(&pk) {
                                                let sig =
                                                    secp.sign_schnorr_no_aux_rand(&msg, &keypair);
                                                res.push((sig, keypair.public_key().into()))
                                            }
                                        }
                                        Ok(res)
                                    }
                                    },
                                    vtxo_inputs.as_slice(),
                                    &connectors_graph.leaves(),
                                    &server_info.forfeit_address,
                                    server_info.dust,
                                )
                                .map_err(Error::from)?
                            }
                        } else {
                            Vec::new()
                        };

                        let commitment_psbt = if onchain_inputs.is_empty() {
                            None
                        } else {
                            let mut commitment_psbt = e.commitment_tx;

                            let sign_for_pk_fn = |pk: &XOnlyPublicKey,
                                                  msg: &secp256k1::Message|
                             -> Result<
                                schnorr::Signature,
                                ark_core::Error,
                            > {
                                self.sign_for_pk(pk, msg)
                                    .map_err(|e| ark_core::Error::ad_hoc(e.to_string()))
                            };

                            sign_commitment_psbt(
                                sign_for_pk_fn,
                                &mut commitment_psbt,
                                &onchain_inputs,
                            )
                            .map_err(Error::from)?;

                            Some(commitment_psbt)
                        };

                        if !signed_forfeit_psbts.is_empty() || commitment_psbt.is_some() {
                            network_client
                                .submit_signed_forfeit_txs(signed_forfeit_psbts, commitment_psbt)
                                .await?;
                        }

                        step = step.next();
                    }
                    StreamEvent::BatchFinalized(e) => {
                        if step != Step::Finalized {
                            continue;
                        }

                        let commitment_txid = e.commitment_txid;

                        tracing::info!(batch_id = e.id, %commitment_txid, "Batch finalized");

                        return Ok(commitment_txid);
                    }
                    StreamEvent::BatchFailed(ref e) => {
                        if Some(&e.id) == batch_id.as_ref() {
                            return Err(Error::ark_server(format!(
                                "batch failed {}: {}",
                                e.id, e.reason
                            )));
                        }

                        tracing::debug!("Unrelated batch failed: {e:?}");
                    }
                    StreamEvent::Heartbeat => {}
                    StreamEvent::StreamStarted(_) => {}
                },
                Some(Err(e)) => {
                    tracing::error!("Got error from event stream");

                    return Err(Error::ark_server(e));
                }
                None => {
                    return Err(Error::ark_server("dropped batch event stream"));
                }
            }
        }

        }
        .await;

        if persist_waiting {
            return match outcome {
                Ok(txid) => Ok(JoinBatchOutcome::Completed(txid)),
                Err(error) => {
                    tracing::warn!(
                        intent_id,
                        error = %error,
                        "batch join stopped after register; keeping the intent for cancel or retry"
                    );
                    Ok(JoinBatchOutcome::Waiting(waiting_intent))
                }
            };
        }

        // Callers that do not persist a waiting intent still drop a failed registration so its
        // inputs are not locked. Boarding-only intents cannot be matched by the server.
        if let Err(e) = &outcome {
            if !cleanup_vtxo_inputs.is_empty() {
                if let Err(delete_error) = self
                    .delete_intents_for(&cleanup_onchain_inputs, cleanup_vtxo_inputs, 1)
                    .await
                {
                    tracing::warn!(
                        intent_id,
                        ?onchain_input_outpoints,
                        ?vtxo_input_outpoints,
                        error = %e,
                        %delete_error,
                        "Did not delete the intent of a failed batch"
                    );
                }
            }
        }

        return outcome.map(JoinBatchOutcome::Completed);

        #[derive(Debug, PartialEq, Eq)]
        enum Step {
            Start,
            BatchStarted,
            BatchSigningStarted,
            Finalized,
        }

        impl Step {
            fn next(&self) -> Step {
                match self {
                    Step::Start => Step::BatchStarted,
                    Step::BatchStarted => Step::BatchSigningStarted,
                    Step::BatchSigningStarted => Step::Finalized,
                    Step::Finalized => Step::Finalized, // we can't go further
                }
            }
        }
    }
}

#[derive(Debug, Clone)]
pub(crate) enum PrepareIntentKind {
    Register,
    EstimateFee,
}

/// The Ark server's rejection of an intent whose input another queued intent already holds.
///
/// arkd returns no error code for it, so this matches the text of the error raised by its intent
/// live store (`internal/infrastructure/live-store/{inmemory,redis}/intents.go`).
const DUPLICATED_INPUT_ERROR: &str = "already registered by another intent";

/// The Ark server's answer to a deletion when no queued intent spends the given inputs.
///
/// Matched against the error text of arkd's `DeleteIntentsByProof`
/// (`internal/core/application/service.go`).
const NO_MATCHING_INTENT_ERROR: &str = "no matching intents found";

/// How often to retry a deletion that found no queued intent, and how long to wait between
/// attempts: together a little over one batch period, the longest an intent is out of the queue.
const DELETE_INTENT_ATTEMPTS: u32 = 15;
const DELETE_INTENT_RETRY_DELAY: std::time::Duration = std::time::Duration::from_secs(5);

#[derive(Debug, Clone)]
pub(crate) enum BatchOutputType {
    Board {
        to_address: ArkAddress,
        to_amount: Amount,
    },
    OffBoard {
        to_address: Address,
        to_amount: Amount,
        change_address: ArkAddress,
        change_amount: Amount,
    },
}

/// Prepared intent data ready for batch registration.
pub(crate) struct PreparedIntent {
    /// The signed intent.
    pub intent: intent::Intent,
    /// The ephemeral cosigner keypair.
    pub cosigner_keypair: Keypair,
    /// VTXO input outpoints (used for event stream topics).
    pub vtxo_input_outpoints: Vec<OutPoint>,
    /// Intent outputs (used to determine batch protocol steps).
    pub outputs: Vec<intent::Output>,
    /// The original onchain inputs (needed for commitment signing).
    pub onchain_inputs: Vec<batch::OnChainInput>,
    /// The original VTXO inputs (needed for forfeit signing).
    pub vtxo_inputs: Vec<intent::Input>,
}

/// Operator quotes used while settling one collaborative exit.
pub const MAX_OFFBOARD_OPERATOR_QUOTES: usize = 3;

/// On-chain output, Ark change, and the fee reserved between them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OffboardSettlement {
    pub onchain_amount: Amount,
    pub change_amount: Amount,
    pub reserved_fee: Amount,
}

/// One step of [`plan_offboard_settlement`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OffboardPlanStep {
    pub settlement: OffboardSettlement,
    pub accepted: bool,
}

/// Failure of [`plan_offboard_settlement`].
#[derive(Debug)]
pub enum OffboardPlanError<E> {
    Split(Error),
    Quote(E),
    FeeDidNotStabilize,
}

struct OffboardReservation<'a> {
    boarding_inputs: &'a [batch::OnChainInput],
    vtxo_inputs: &'a [intent::Input],
    total: Amount,
    requested_onchain: Amount,
    dust: Amount,
    onchain_script: &'a str,
    change_script: &'a str,
}

struct PreparedOffboard {
    server_info: server::Info,
    boarding_inputs: Vec<batch::OnChainInput>,
    vtxo_inputs: Vec<intent::Input>,
    to_address: Address,
    change_address: ArkAddress,
    settlement: OffboardSettlement,
}

pub(crate) struct PreparedVtxoSelectionOffboard {
    pub(crate) server_info: server::Info,
    pub(crate) vtxo_inputs: Vec<intent::Input>,
    pub(crate) to_address: Address,
    pub(crate) change_address: ArkAddress,
    pub(crate) settlement: OffboardSettlement,
}

/// Local reservation for a collaborative exit, plus the operator fee programs used to price it.
pub struct CollaborativeRedeemQuote {
    pub settlement: OffboardSettlement,
    pub fees: Option<server::FeeInfo>,
}

fn offboard_plan_error(error: OffboardPlanError<Error>) -> Error {
    match error {
        OffboardPlanError::Split(error) | OffboardPlanError::Quote(error) => error,
        OffboardPlanError::FeeDidNotStabilize => {
            Error::ad_hoc("collaborative exit intent fee did not stabilize")
        }
    }
}

/// Split a collaborative exit after one fee quote.
pub fn offboard_outputs_for_fee(
    total: Amount,
    requested_onchain: Amount,
    dust: Amount,
    quoted_fee: Amount,
) -> Result<OffboardSettlement, Error> {
    let remainder = total.checked_sub(requested_onchain).ok_or_else(|| {
        Error::coin_select(format!(
            "insufficient balance: {total} < {requested_onchain} (send)"
        ))
    })?;

    if remainder >= quoted_fee {
        let change_amount = remainder - quoted_fee;
        if change_amount == Amount::ZERO || change_amount >= dust {
            return Ok(OffboardSettlement {
                onchain_amount: requested_onchain,
                change_amount,
                reserved_fee: quoted_fee,
            });
        }
        return Ok(OffboardSettlement {
            onchain_amount: requested_onchain,
            change_amount: Amount::ZERO,
            reserved_fee: remainder,
        });
    }

    let onchain_amount = total.checked_sub(quoted_fee).ok_or_else(|| {
        Error::coin_select(format!(
            "insufficient balance: {total} < {quoted_fee} (fee)"
        ))
    })?;
    if onchain_amount < dust {
        return Err(Error::ad_hoc(format!(
            "cannot collaboratively exit into sub-dust output: {onchain_amount} < {dust}"
        )));
    }
    Ok(OffboardSettlement {
        onchain_amount,
        change_amount: Amount::ZERO,
        reserved_fee: quoted_fee,
    })
}

/// Apply one operator quote to the settlement that was just quoted.
pub fn refine_offboard_settlement(
    current: &OffboardSettlement,
    total: Amount,
    requested_onchain: Amount,
    dust: Amount,
    quoted_fee: Amount,
) -> Result<OffboardPlanStep, Error> {
    let settlement = offboard_outputs_for_fee(total, requested_onchain, dust, quoted_fee)?;
    let accepted = settlement.onchain_amount == current.onchain_amount
        && settlement.change_amount == current.change_amount
        && settlement.reserved_fee >= quoted_fee;
    Ok(OffboardPlanStep {
        settlement,
        accepted,
    })
}

/// Quote the pre-fee shape, then the shape that quote implies, up to
/// [`MAX_OFFBOARD_OPERATOR_QUOTES`] times.
pub fn plan_offboard_settlement<E>(
    total: Amount,
    requested_onchain: Amount,
    dust: Amount,
    mut quote_fee: impl FnMut(Amount, Amount) -> Result<Amount, E>,
) -> Result<OffboardSettlement, OffboardPlanError<E>> {
    let mut settlement = offboard_outputs_for_fee(total, requested_onchain, dust, Amount::ZERO)
        .map_err(OffboardPlanError::Split)?;
    for _ in 0..MAX_OFFBOARD_OPERATOR_QUOTES {
        let quoted_fee = quote_fee(settlement.onchain_amount, settlement.change_amount)
            .map_err(OffboardPlanError::Quote)?;
        let step =
            refine_offboard_settlement(&settlement, total, requested_onchain, dust, quoted_fee)
                .map_err(OffboardPlanError::Split)?;
        if step.accepted {
            return Ok(step.settlement);
        }
        settlement = step.settlement;
    }
    Err(OffboardPlanError::FeeDidNotStabilize)
}

pub(crate) fn with_vtxo_fee_timestamps(
    mut input: intent::Input,
    created_at: i64,
    expires_at: i64,
) -> intent::Input {
    input.set_intent_fee_timestamps(expires_at, created_at);
    input
}

fn intent_input_from_annotated_vtxo(
    entry: &crate::contract::AnnotatedVtxo,
) -> Result<intent::Input, Error> {
    let spend_selection = entry.spend_selection(SpendPathKind::Forfeit)?;
    let vtxo = entry.vtxo();
    Ok(with_vtxo_fee_timestamps(
        intent::Input::new_with_spend_selection(
            vtxo.outpoint,
            entry.exit_delay()?,
            TxOut {
                value: vtxo.amount,
                script_pubkey: entry.script_pubkey(),
            },
            entry.tapscripts(),
            spend_selection,
            false,
            vtxo.is_swept,
            vtxo.assets.clone(),
        ),
        vtxo.created_at,
        vtxo.expires_at,
    ))
}

/// Indexer VTXOs must carry expiry and birth. Inputs that opted out (ArkNotes) are skipped.
/// A VTXO with neither is an error, so a forgotten timestamp cannot quote as zero.
fn offchain_fee_input_from_intent(
    input: &intent::Input,
) -> Result<Option<ark_fees::OffchainInput>, Error> {
    if !input.includes_intent_fee() {
        return Ok(None);
    }
    let expiry = input.intent_fee_expiry().ok_or_else(|| {
        Error::ad_hoc(format!(
            "VTXO {} is missing indexer expiry for the intent fee",
            input.outpoint()
        ))
    })?;
    let birth = input.intent_fee_birth().ok_or_else(|| {
        Error::ad_hoc(format!(
            "VTXO {} is missing indexer birth for the intent fee",
            input.outpoint()
        ))
    })?;
    Ok(Some(ark_fees::OffchainInput {
        amount: input.amount().to_sat(),
        expiry: Some(expiry),
        birth: Some(birth),
        input_type: ark_fees::VtxoType::Vtxo,
        weight: 1.0,
    }))
}

fn intent_output_amount(output: &intent::Output) -> Amount {
    match output {
        intent::Output::Offchain(tx_out)
        | intent::Output::Onchain(tx_out)
        | intent::Output::AssetPacket(tx_out) => tx_out.value,
    }
}

fn reserved_intent_fee(
    onchain_inputs: &[batch::OnChainInput],
    vtxo_inputs: &[intent::Input],
    outputs: &[intent::Output],
) -> Amount {
    let input_amount = onchain_inputs
        .iter()
        .fold(Amount::ZERO, |total, input| total + input.amount())
        + vtxo_inputs
            .iter()
            .fold(Amount::ZERO, |total, input| total + input.amount());
    let output_amount = outputs.iter().fold(Amount::ZERO, |total, output| {
        total + intent_output_amount(output)
    });
    input_amount
        .checked_sub(output_amount)
        .unwrap_or(Amount::ZERO)
}

/// The reserved gap covers the operator quote when it is at least that quote.
/// A non-positive operator fee is already covered.
pub(crate) fn reserved_fee_covers_operator_quote(
    reserved: Amount,
    operator_fee: SignedAmount,
) -> bool {
    let operator_sats = operator_fee.to_sat();
    if operator_sats <= 0 {
        return true;
    }
    reserved.to_sat() >= operator_sats as u64
}

/// Boarding inputs and total passed into `reserved_offboard_settlement`.
///
/// arkd rejects an off-board intent that also spends a boarding output:
/// INVALID_INTENT_PROOF (23) "cannot include onchain inputs and outputs".
/// A still-listed boarding UTXO is dropped, and its value leaves the total.
fn offboard_inputs_without_boarding(
    fetched_boarding_inputs: Vec<batch::OnChainInput>,
    fetched_total: Amount,
) -> (Vec<batch::OnChainInput>, Amount) {
    let boarding_amount = fetched_boarding_inputs
        .iter()
        .fold(Amount::ZERO, |acc, input| acc + input.amount());
    let total_without_boarding = fetched_total
        .checked_sub(boarding_amount)
        .unwrap_or(Amount::ZERO);
    (Vec::new(), total_without_boarding)
}

#[cfg(test)]
mod offboard_input_tests {
    use super::offboard_inputs_without_boarding;
    use ark_core::batch::OnChainInput;
    use ark_core::BoardingOutput;
    use bitcoin::secp256k1::PublicKey;
    use bitcoin::secp256k1::Secp256k1;
    use bitcoin::Amount;
    use bitcoin::Network;
    use bitcoin::OutPoint;
    use bitcoin::Sequence;
    use std::str::FromStr;

    fn boarding_input(amount: Amount) -> OnChainInput {
        let secp = Secp256k1::new();
        let server = PublicKey::from_str(
            "0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798",
        )
        .expect("server key")
        .x_only_public_key()
        .0;
        let owner = PublicKey::from_str(
            "02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5",
        )
        .expect("owner key")
        .x_only_public_key()
        .0;
        let exit_delay = Sequence::from_seconds_ceil(86_400).expect("exit delay");
        let boarding = BoardingOutput::new(&secp, server, owner, exit_delay, Network::Signet)
            .expect("boarding output");
        let (script, control_block) = boarding.forfeit_spend_info();
        OnChainInput::new(
            boarding.exit_delay(),
            boarding.script_pubkey(),
            boarding.tapscripts(),
            (script, control_block),
            owner,
            amount,
            OutPoint::default(),
        )
    }

    #[test]
    fn collaborative_exit_drops_a_still_listed_boarding_output() {
        let boarding_amount = Amount::from_sat(200_000);
        let vtxo_amount = Amount::from_sat(198_000);
        let (boarding_inputs, total) = offboard_inputs_without_boarding(
            vec![boarding_input(boarding_amount)],
            boarding_amount + vtxo_amount,
        );

        assert!(
            boarding_inputs.is_empty(),
            "a still-listed boarding output must not be passed into the off-board settlement"
        );
        assert_eq!(total, vtxo_amount);
    }

    #[test]
    fn boarding_amount_above_the_fetched_total_zeroes_the_offboard_total() {
        let (boarding_inputs, total) = offboard_inputs_without_boarding(
            vec![boarding_input(Amount::from_sat(500))],
            Amount::from_sat(100),
        );

        assert!(boarding_inputs.is_empty());
        assert_eq!(total, Amount::ZERO);
    }
}

#[cfg(test)]
mod intent_fee_timestamp_tests {
    use super::offchain_fee_input_from_intent;
    use super::reserved_fee_covers_operator_quote;
    use super::with_vtxo_fee_timestamps;
    use ark_core::Vtxo;
    use ark_fees::Config;
    use ark_fees::Estimator;
    use bitcoin::secp256k1::PublicKey;
    use bitcoin::secp256k1::Secp256k1;
    use bitcoin::Amount;
    use bitcoin::Network;
    use bitcoin::OutPoint;
    use bitcoin::SignedAmount;
    use bitcoin::TxOut;
    use std::str::FromStr;

    const MUTINYNET_OFFCHAIN_INPUT_PROGRAM: &str =
        "inputType == 'vtxo' && expiry - now() > 518656.0 ? amount * 0.002 : 0.0";
    /// 2100-01-01T00:00:00Z. Stays more than 518656 seconds ahead of `now()`.
    const VTXO_EXPIRY_INSIDE_MUTINYNET_FEE_WINDOW: i64 = 4_102_444_800;

    fn ten_thousand_sat_vtxo_input(expiry: Option<i64>) -> ark_core::intent::Input {
        let secp = Secp256k1::new();
        let server = PublicKey::from_str(
            "0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798",
        )
        .expect("server key")
        .x_only_public_key()
        .0;
        let owner = PublicKey::from_str(
            "02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5",
        )
        .expect("owner key")
        .x_only_public_key()
        .0;
        let exit_delay = bitcoin::Sequence::from_seconds_ceil(86_400).expect("exit delay");
        let vtxo =
            Vtxo::new_default(&secp, server, owner, exit_delay, Network::Signet).expect("vtxo");
        let (script, control_block) = vtxo.forfeit_spend_info().expect("forfeit spend info");
        let input = ark_core::intent::Input::new(
            OutPoint::default(),
            exit_delay,
            None,
            TxOut {
                value: Amount::from_sat(10_000),
                script_pubkey: vtxo.script_pubkey(),
            },
            vtxo.tapscripts(),
            (script, control_block),
            false,
            false,
            Vec::new(),
        );
        match expiry {
            Some(expires_at) => with_vtxo_fee_timestamps(input, 1_700_000_000, expires_at),
            None => input,
        }
    }

    #[test]
    fn mutinynet_intent_fee_is_zero_until_vtxo_expiry_is_set() {
        let estimator = Estimator::new(Config {
            intent_offchain_input_program: MUTINYNET_OFFCHAIN_INPUT_PROGRAM.to_string(),
            ..Config::default()
        })
        .expect("Mutinynet offchain-input CEL compiles");

        let missing_expiry = offchain_fee_input_from_intent(&ten_thousand_sat_vtxo_input(None))
            .expect_err("a VTXO without indexer expiry is not priced as zero");
        assert!(missing_expiry
            .to_string()
            .contains("missing indexer expiry"));

        let with_expiry = offchain_fee_input_from_intent(&ten_thousand_sat_vtxo_input(Some(
            VTXO_EXPIRY_INSIDE_MUTINYNET_FEE_WINDOW,
        )))
        .expect("expiry is priced")
        .expect("indexed VTXO is included");
        assert_eq!(
            with_expiry.expiry,
            Some(VTXO_EXPIRY_INSIDE_MUTINYNET_FEE_WINDOW)
        );
        assert_eq!(with_expiry.birth, Some(1_700_000_000));
        assert_eq!(
            estimator
                .eval_offchain_input(with_expiry)
                .expect("future expiry evaluates")
                .to_satoshis(),
            20
        );
    }

    #[test]
    fn reserved_gap_must_cover_a_positive_operator_quote() {
        assert!(reserved_fee_covers_operator_quote(
            Amount::from_sat(20),
            SignedAmount::from_sat(20)
        ));
        assert!(!reserved_fee_covers_operator_quote(
            Amount::from_sat(0),
            SignedAmount::from_sat(20)
        ));
        assert!(reserved_fee_covers_operator_quote(
            Amount::from_sat(0),
            SignedAmount::from_sat(0)
        ));
        assert!(reserved_fee_covers_operator_quote(
            Amount::from_sat(0),
            SignedAmount::from_sat(-1)
        ));
    }
}
