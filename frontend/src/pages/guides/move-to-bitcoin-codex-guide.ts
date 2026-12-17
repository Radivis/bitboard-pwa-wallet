export const BITCOIN_CODEX_APP_HOSTNAME = 'app.bitcoin-codex.com'

export const BITCOIN_CODEX_APP_ORIGIN = 'https://app.bitcoin-codex.com'

export const MOVE_TO_BITCOIN_CODEX_GUIDE_HEADING = 'Move to bitcoin-codex.com'

export const MOVE_TO_BITCOIN_CODEX_SETTINGS_SECURITY_LINK_LABEL = 'Settings → Security'

export function showMoveToBitcoinCodexGuide(hostname: string): boolean {
  return hostname !== BITCOIN_CODEX_APP_HOSTNAME
}

export type MoveToBitcoinCodexGuideLinkDestination =
  | 'settings-security'
  | 'settings-data-backups'
  | 'app-origin'

export interface MoveToBitcoinCodexGuideParagraph {
  leading: string
  link?: {
    label: string
    destination: MoveToBitcoinCodexGuideLinkDestination
  }
  trailing?: string
}

export interface MoveToBitcoinCodexGuideStepContent {
  step: number
  title: string
  /** Export needs an app password, so near-zero mode is called out on this step. */
  showNearZeroPasswordNotice?: boolean
  paragraphs: readonly MoveToBitcoinCodexGuideParagraph[]
}

export const MOVE_TO_BITCOIN_CODEX_NEAR_ZERO_PARAGRAPH: MoveToBitcoinCodexGuideParagraph = {
  leading:
    'Wallet export needs an app password, and near-zero mode does not have one. Open ',
  link: {
    label: MOVE_TO_BITCOIN_CODEX_SETTINGS_SECURITY_LINK_LABEL,
    destination: 'settings-security',
  },
  trailing:
    ' and choose Set a real password. That leaves near-zero mode. Then return here and export.',
}

export const MOVE_TO_BITCOIN_CODEX_GUIDE_STEPS: readonly MoveToBitcoinCodexGuideStepContent[] = [
  {
    step: 1,
    title: 'Why this move is necessary',
    paragraphs: [
      {
        leading:
          'Browsers store data based on the domain, so a new domain is not associated with any app data.',
      },
      {
        leading:
          'Restoring a wallet with the seed phrase is a possible alternative, but means that all app settings and Bitcoin-related data are lost. That is particularly critical during a unilateral emergency exit, because the required data only exists in the browser database.',
      },
    ],
  },
  {
    step: 2,
    title: 'Export the wallet',
    showNearZeroPasswordNotice: true,
    paragraphs: [
      {
        leading: 'On this site, open ',
        link: {
          label: MOVE_TO_BITCOIN_CODEX_SETTINGS_SECURITY_LINK_LABEL,
          destination: 'settings-data-backups',
        },
        trailing: ' and go to Data Backups.',
      },
      {
        leading:
          'Choose Export wallet data. Sign the ZIP with your Bitcoin Codex app password, entered twice. The import on the new app asks for that same password.',
      },
      {
        leading:
          "The ZIP is this device's wallet database plus a signature. It does not include Lab data. If you use Lab, export that ZIP from the same card.",
      },
      {
        leading: 'Keep the file until the wallet is visible on the new app.',
      },
    ],
  },
  {
    step: 3,
    title: 'Import on app.bitcoin-codex.com',
    paragraphs: [
      {
        leading: 'Open ',
        link: { label: BITCOIN_CODEX_APP_ORIGIN, destination: 'app-origin' },
        trailing: '.',
      },
      {
        leading:
          'There, open Settings → Security → Data Backups and choose Import wallet backup. Select the ZIP.',
      },
      {
        leading:
          'Enter the signing password from the export. Import replaces the wallet database on that site. A new site starts empty, so there is no wallet there to keep.',
      },
      {
        leading:
          'If you exported Lab data, import that ZIP on the same card. The wallet ZIP does not restore Lab.',
      },
    ],
  },
  {
    step: 4,
    title: 'Use the new address',
    paragraphs: [
      {
        leading: 'After the new site shows your wallet, use ',
        link: { label: BITCOIN_CODEX_APP_ORIGIN, destination: 'app-origin' },
        trailing: ' from then on.',
      },
      {
        leading:
          'A bookmark or an installed app still opens this address. Bookmark the new app, or install it from the browser, and leave the old shortcut behind.',
      },
      {
        leading:
          "Your seed phrase still recovers the wallet if the ZIP is lost. The ZIP is a copy of this device's database, not a substitute for that phrase.",
      },
    ],
  },
]

export function moveToBitcoinCodexGuideParagraphText(
  paragraph: MoveToBitcoinCodexGuideParagraph,
): string {
  return `${paragraph.leading}${paragraph.link?.label ?? ''}${paragraph.trailing ?? ''}`
}

export function parseMoveToBitcoinCodexGuideStep(stepParam: string): number | null {
  const step = Number(stepParam)
  if (!Number.isInteger(step) || String(step) !== stepParam) return null
  if (!MOVE_TO_BITCOIN_CODEX_GUIDE_STEPS.some((entry) => entry.step === step)) return null
  return step
}

export function moveToBitcoinCodexGuideStepContent(
  step: number,
): MoveToBitcoinCodexGuideStepContent {
  const content = MOVE_TO_BITCOIN_CODEX_GUIDE_STEPS.find((entry) => entry.step === step)
  if (!content) {
    throw new Error(`Unknown move-to-bitcoin-codex guide step: ${step}`)
  }
  return content
}
