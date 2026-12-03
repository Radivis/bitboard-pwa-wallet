use bdk_wallet::KeychainKind;
use bdk_wallet::Wallet;
use bdk_wallet::bitcoin::secp256k1::Secp256k1;
use bdk_wallet::chain::DescriptorExt;
use bdk_wallet::miniscript::Descriptor;
use bdk_wallet::miniscript::DescriptorPublicKey;
use bdk_wallet::miniscript::descriptor::KeyMap;

use crate::descriptors;
use crate::error::CryptoError;
use crate::types::{AddressType, BitcoinNetwork};

/// Install signing keys for one operation, then remove them.
///
/// The wallet stays watch-only outside this call. A mnemonic that does not match the
/// loaded descriptors returns [`CryptoError::SigningKeyMismatch`] and installs nothing.
pub fn with_signing_keys<F, R>(
    wallet: &mut Wallet,
    mnemonic: &str,
    network: BitcoinNetwork,
    address_type: AddressType,
    account_id: u32,
    operation: F,
) -> Result<R, CryptoError>
where
    F: FnOnce(&mut Wallet) -> Result<R, CryptoError>,
{
    let (external_keymap, internal_keymap) =
        keymaps_matching_wallet(wallet, mnemonic, network, address_type, account_id)?;
    wallet.set_keymaps([
        (KeychainKind::External, external_keymap),
        (KeychainKind::Internal, internal_keymap),
    ]);
    let operation_result = operation(wallet);
    clear_signing_keys(wallet);
    operation_result
}

fn keymaps_matching_wallet(
    wallet: &Wallet,
    mnemonic: &str,
    network: BitcoinNetwork,
    address_type: AddressType,
    account_id: u32,
) -> Result<(KeyMap, KeyMap), CryptoError> {
    let private_descriptors =
        descriptors::derive_descriptors(mnemonic, network, address_type, account_id)?;
    let secp = Secp256k1::signing_only();
    let (external_public, external_keymap) =
        parse_private_descriptor(&secp, &private_descriptors.external_descriptor)?;
    let (internal_public, internal_keymap) =
        parse_private_descriptor(&secp, &private_descriptors.internal_descriptor)?;

    let external_matches = external_public.descriptor_id()
        == wallet
            .public_descriptor(KeychainKind::External)
            .descriptor_id();
    let internal_matches = internal_public.descriptor_id()
        == wallet
            .public_descriptor(KeychainKind::Internal)
            .descriptor_id();
    if !external_matches || !internal_matches {
        return Err(CryptoError::SigningKeyMismatch(
            "mnemonic does not match the loaded descriptors".to_string(),
        ));
    }

    Ok((external_keymap, internal_keymap))
}

fn parse_private_descriptor(
    secp: &Secp256k1<bdk_wallet::bitcoin::secp256k1::SignOnly>,
    private_descriptor: &str,
) -> Result<(Descriptor<DescriptorPublicKey>, KeyMap), CryptoError> {
    Descriptor::<DescriptorPublicKey>::parse_descriptor(secp, private_descriptor)
        .map_err(|error| CryptoError::Descriptor(error.to_string()))
}

fn clear_signing_keys(wallet: &mut Wallet) {
    wallet.set_keymaps([
        (KeychainKind::External, KeyMap::new()),
        (KeychainKind::Internal, KeyMap::new()),
    ]);
}
