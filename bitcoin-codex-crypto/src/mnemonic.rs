use bdk_wallet::keys::GeneratableKey;
use bdk_wallet::keys::bip39::{Language, Mnemonic, WordCount};
use bdk_wallet::miniscript::Tap;

use crate::error::CryptoError;

/// Generate a new BIP39 mnemonic with the given word count.
///
/// Only 12 and 24 word mnemonics are supported (per wallet spec).
/// Returns the mnemonic as a space-separated string.
pub fn generate_mnemonic(word_count: u32) -> Result<String, CryptoError> {
    let word_count_enum = match word_count {
        12 => WordCount::Words12,
        24 => WordCount::Words24,
        _ => {
            return Err(CryptoError::Mnemonic(format!(
                "Unsupported word count: {}. Only 12 and 24 are supported.",
                word_count
            )));
        }
    };

    let generated =
        <Mnemonic as GeneratableKey<Tap>>::generate((word_count_enum, Language::English)).map_err(
            |e| {
                CryptoError::Mnemonic(
                    e.map(|err| err.to_string())
                        .unwrap_or_else(|| "Mnemonic generation failed".to_string()),
                )
            },
        )?;

    Ok(generated.to_string())
}

/// Collapse whitespace and fold each word to lowercase.
///
/// BIP39 English words are stored in lowercase. Letter case is not part of the
/// phrase: "Abandon" and "abandon" are the same word, and the seed is derived
/// from the canonical wordlist spelling.
pub fn normalize_mnemonic_input(mnemonic_str: &str) -> String {
    mnemonic_str
        .split_whitespace()
        .map(str::to_lowercase)
        .collect::<Vec<_>>()
        .join(" ")
}

/// Parse an English BIP39 mnemonic, ignoring letter case and extra spaces.
pub(crate) fn parse_english_mnemonic(mnemonic_str: &str) -> Result<Mnemonic, CryptoError> {
    let normalized_mnemonic = normalize_mnemonic_input(mnemonic_str);
    Mnemonic::parse_in(Language::English, &normalized_mnemonic)
        .map_err(|e| CryptoError::Mnemonic(e.to_string()))
}

/// Validate a BIP39 mnemonic string.
///
/// Checks that all words are valid BIP39 English words and the
/// checksum is correct. Letter case is ignored. Returns Ok(()) on success.
pub fn validate_mnemonic(mnemonic_str: &str) -> Result<(), CryptoError> {
    parse_english_mnemonic(mnemonic_str)?;
    Ok(())
}
