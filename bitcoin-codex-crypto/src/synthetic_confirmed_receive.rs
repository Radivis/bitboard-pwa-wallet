//! Local confirmed receive used to give a wallet a known balance without Esplora.
//!
//! The coin is not broadcast. The checkpoint extends the wallet's existing chain, so the
//! network genesis already stored in the changeset stays intact and a later load succeeds.

use std::collections::BTreeSet;
use std::sync::Arc;

use bdk_wallet::chain::{BlockId, ConfirmationBlockTime, TxUpdate};
use bdk_wallet::{KeychainKind, Update, Wallet};
use bitcoin::hashes::Hash;
use bitcoin::{Amount, BlockHash, OutPoint, Transaction, TxIn, TxOut, transaction};

use crate::error::CryptoError;

const SYNTHETIC_RECEIVE_CONFIRMATION_TIME: u64 = 1_700_000_000;

/// Pay `amount_sats` to external address 0 and anchor that transaction on the next block.
pub fn stage_synthetic_confirmed_receive(
    wallet: &mut Wallet,
    amount_sats: u64,
) -> Result<(), CryptoError> {
    if amount_sats == 0 {
        return Err(CryptoError::Wallet(
            "synthetic confirmed receive amount must be positive".to_string(),
        ));
    }

    if wallet.derivation_index(KeychainKind::External).is_none() {
        wallet.reveal_next_address(KeychainKind::External);
    }
    let receive_address = wallet.peek_address(KeychainKind::External, 0).address;

    let funding_tx = Transaction {
        version: transaction::Version(2),
        lock_time: bitcoin::absolute::LockTime::ZERO,
        input: vec![TxIn {
            previous_output: OutPoint::new(bitcoin::Txid::from_byte_array([1u8; 32]), 0),
            ..Default::default()
        }],
        output: vec![TxOut {
            value: Amount::from_sat(amount_sats),
            script_pubkey: receive_address.script_pubkey(),
        }],
    };
    let txid = funding_tx.compute_txid();

    let chain_tip = wallet.local_chain().tip();
    let next_block = BlockId {
        height: chain_tip.height().saturating_add(1),
        hash: BlockHash::from_byte_array([0x11; 32]),
    };
    let extended_chain = chain_tip.insert(next_block);

    let anchor = ConfirmationBlockTime {
        block_id: next_block,
        confirmation_time: SYNTHETIC_RECEIVE_CONFIRMATION_TIME,
    };
    let mut tx_update = TxUpdate::<ConfirmationBlockTime>::default();
    tx_update.txs.push(Arc::new(funding_tx));
    tx_update.anchors = BTreeSet::from([(anchor, txid)]);

    wallet
        .apply_update(Update {
            tx_update,
            chain: Some(extended_chain),
            ..Default::default()
        })
        .map_err(|err| CryptoError::Wallet(err.to_string()))?;
    Ok(())
}
