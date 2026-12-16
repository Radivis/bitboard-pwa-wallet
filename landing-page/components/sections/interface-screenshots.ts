export interface LandingScreenshot {
  src: string;
  label: string;
  alt: string;
}

export interface LandingScreenshotGroup {
  title: string;
  shots: LandingScreenshot[];
}

const screenshot = (fileName: string, label: string, alt: string): LandingScreenshot => ({
  src: `/screenshots/${fileName}`,
  label,
  alt,
});

export const LANDING_SCREENSHOT_GROUPS: LandingScreenshotGroup[] = [
  {
    title: 'Wallet',
    shots: [
      screenshot(
        'Infomode_setup.png',
        'Infomode',
        'Infomode explaining that wallet creation stays paused until the help overlay is turned off',
      ),
      screenshot(
        'create_wallet_step2.png',
        'Create wallet',
        'Create wallet step showing the twelve-word recovery phrase to write down',
      ),
      screenshot(
        'wallet_management.png',
        'Management',
        'Wallet management screen for renaming, switching wallets, and backing up the seed phrase',
      ),
      screenshot(
        'network_selector_over_dashboard.png',
        'Networks',
        'Dashboard with the network menu open for Mainnet, Testnet 4, Signet, Mutinynet, and Labnet',
      ),
      screenshot(
        'send.png',
        'Send',
        'Send Bitcoin form with a recipient address, amount, and fee rate',
      ),
      screenshot(
        'receive.png',
        'Receive',
        'Receive Bitcoin screen with a Taproot address and QR code',
      ),
    ],
  },
  {
    title: 'Learn',
    shots: [
      screenshot(
        'guides_exchanges_1.png',
        'Exchange guide',
        'Illustrated guide for choosing a Bitcoin exchange',
      ),
      screenshot(
        'library_index.png',
        'Library',
        'Library index of Bitcoin articles from beginner through advanced',
      ),
      screenshot(
        'library_tags.png',
        'Tags',
        'Library filtered to articles tagged Blockchain',
      ),
      screenshot(
        'library_bitcoin_complicated.png',
        'Article',
        'Library article explaining why Bitcoin is complicated',
      ),
      screenshot(
        'library_ecdsa.png',
        'ECDSA',
        'Library page walking through ECDSA signature verification',
      ),
    ],
  },
  {
    title: 'Lab',
    shots: [
      screenshot(
        'lab_control.png',
        'Entities',
        'Lab control screen for creating simulator wallets',
      ),
      screenshot(
        'lab_addresses.png',
        'Addresses',
        'Lab address list with balances for a simulator wallet',
      ),
      screenshot(
        'lab_mined_blocks.png',
        'Mined blocks',
        'Lab list of mined blocks and their fees',
      ),
      screenshot(
        'lab_txs_in_block.png',
        'Block',
        'Lab view of the transactions inside a mined block',
      ),
      screenshot(
        'lab_tx_details.png',
        'Transaction',
        'Lab transaction detail with inputs and outputs',
      ),
    ],
  },
  {
    title: 'Settings & exits',
    shots: [
      screenshot(
        'settings_features.png',
        'Features',
        'Settings toggles for mainnet, Arkade, Bark, Lightning, and sync',
      ),
      screenshot(
        'settings_security.png',
        'Security',
        'Security settings for the app password, backups, and deleting local data',
      ),
      screenshot(
        'arkade_unilateral_exit.png',
        'Arkade exit',
        'Arkade unilateral exit in progress, showing the leaf VTXO',
      ),
      screenshot(
        'bark_emergency_exit.png',
        'Bark exit',
        'Bark emergency exit tree with completed steps',
      ),
    ],
  },
];

export function findLandingScreenshot(src: string | null): LandingScreenshot | undefined {
  if (!src) {
    return undefined;
  }
  for (const group of LANDING_SCREENSHOT_GROUPS) {
    const match = group.shots.find((shot) => shot.src === src);
    if (match) {
      return match;
    }
  }
  return undefined;
}
