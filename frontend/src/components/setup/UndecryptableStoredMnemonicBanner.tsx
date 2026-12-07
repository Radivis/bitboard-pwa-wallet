import { DesignBanner } from '@/components/design/DesignBanner'

const WALLETS_PAGE_PATH = '/wallet/wallets'

/**
 * Shown when import is blocked because an existing wallet's stored seed phrase cannot be
 * decrypted. Explains deleting and re-importing that wallet, and when not to.
 */
export function UndecryptableStoredMnemonicBanner({
  walletId,
  walletName,
}: {
  walletId: number
  walletName: string | null
}) {
  const walletReference = walletName == null ? `wallet ${walletId}` : `“${walletName}”`
  const unreadableNameNote =
    walletName == null
      ? ` Its name could not be read, so it is identified by its id (wallet ${walletId}).`
      : ''

  return (
    <DesignBanner
      role="alert"
      status="error"
      title={`The seed phrase of ${walletReference} could not be read`}
      description={`Before importing, Bitcoin Codex checks that the seed phrase is not already in use. The stored seed phrase of ${walletReference} could not be decrypted, so that wallet’s data on this device may be damaged.${unreadableNameNote}`}
      optionalContent={
        <ul className="list-disc space-y-2 pl-5">
          <li>
            If you have the seed phrase of {walletReference} written down, you can delete that
            wallet and import it again from its seed phrase.
          </li>
          <li>
            <strong>Do not delete it without that seed phrase.</strong> Bitcoin Codex cannot show it to
            you anymore, and any funds in {walletReference} would be lost.
          </li>
          <li>
            Deleting also removes data kept only on this device, such as Lightning connections and
            Arkade state. If you can, move off-chain funds out of {walletReference} first.
          </li>
        </ul>
      }
      primaryAction={{ label: 'Open Wallets', to: WALLETS_PAGE_PATH }}
    />
  )
}
