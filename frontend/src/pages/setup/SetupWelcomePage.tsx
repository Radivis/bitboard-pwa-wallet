import { Link } from '@tanstack/react-router'
import { Plus, Download } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { DesignButton } from '@/components/design/DesignButton'
import {
  designButtonCardMaxWidthClassName,
  designButtonMaxWidthClassName,
} from '@/components/design/design-classes'
import { SetupCardActions } from '@/components/setup/SetupCardActions'
import {
  DesignCard,
  DesignCardContent,
  DesignCardDescription,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { designTypeClassName } from '@/components/design/design-type'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import { useWallets } from '@/db/hooks'
import { cn } from '@/lib/shared/utils'

const WALLET_SETUP_TITLE = 'Wallet setup'
const FIRST_WALLET_SETUP_DESCRIPTION = 'Create your first Bitcoin Codex wallet.'
const ANOTHER_WALLET_SETUP_DESCRIPTION = 'Add another Bitcoin Codex wallet.'

function walletSetupDescription(walletCount: number): string {
  if (walletCount === 0) {
    return FIRST_WALLET_SETUP_DESCRIPTION
  }
  return ANOTHER_WALLET_SETUP_DESCRIPTION
}

export function SetupWelcomePage() {
  const { data: wallets } = useWallets()
  const description = wallets == null ? null : walletSetupDescription(wallets.length)

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3">
        <PageHeader title={WALLET_SETUP_TITLE} />
        {description != null ? (
          <p className={cn(designTypeClassName.regular, 'text-[var(--design-text-subdued)]')}>
            {description}
          </p>
        ) : null}
      </header>

      <InfomodeWrapper
        infoId="setup-create-wallet-card"
        infoTitle="Create a brand-new wallet"
        infoText="Pick this if you have never used this app before. Bitcoin Codex will create a secret list of words called a recovery phrase (sometimes called a seed phrase). Those words are the backup for your money—there is no bank to reset your password. You will write them down and keep them safe. After that, you choose a password to lock the wallet on this device."
        className={cn('mx-auto w-full rounded-xl', designButtonCardMaxWidthClassName)}
      >
        <DesignCard className={cn('w-full', designButtonCardMaxWidthClassName)}>
          <DesignCardHeader>
            <DesignCardTitle>Create New Wallet</DesignCardTitle>
            <DesignCardDescription>
              Generate a new seed phrase and set up a fresh wallet. Best for
              first-time users.
            </DesignCardDescription>
          </DesignCardHeader>
          <DesignCardContent>
            <SetupCardActions>
              <Link
                to="/wallet/setup/create"
                className={cn('flex w-full justify-center', designButtonMaxWidthClassName)}
              >
                <DesignButton className="w-full" icon={<Plus />}>
                  Create New Wallet
                </DesignButton>
              </Link>
            </SetupCardActions>
          </DesignCardContent>
        </DesignCard>
      </InfomodeWrapper>

      <InfomodeWrapper
        infoId="setup-import-wallet-card"
        infoTitle="Bring back a wallet you already have"
        infoText="Choose this if you used another Bitcoin wallet before and still have your recovery phrase (your list of backup words). Typing those words here loads the same wallet into Bitcoin Codex—your balance and addresses come back with you. Never share these words with anyone; they control your funds."
        className={cn('mx-auto w-full rounded-xl', designButtonCardMaxWidthClassName)}
      >
        <DesignCard className={cn('w-full', designButtonCardMaxWidthClassName)}>
          <DesignCardHeader>
            <DesignCardTitle>Import Existing Wallet</DesignCardTitle>
            <DesignCardDescription>
              Restore a wallet from an existing seed phrase. Use this if you
              already have a backup.
            </DesignCardDescription>
          </DesignCardHeader>
          <DesignCardContent>
            <SetupCardActions>
              <Link
                to="/wallet/setup/import"
                className={cn('flex w-full justify-center', designButtonMaxWidthClassName)}
              >
                <DesignButton appearance="secondary" className="w-full" icon={<Download />}>
                  Import Wallet
                </DesignButton>
              </Link>
            </SetupCardActions>
          </DesignCardContent>
        </DesignCard>
      </InfomodeWrapper>
    </div>
  )
}
