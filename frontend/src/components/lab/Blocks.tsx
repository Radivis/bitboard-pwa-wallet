import { type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { Hash, Wallet } from 'lucide-react'
import { DesignButton } from '@/components/design/DesignButton'
import { sectionGapClassName } from '@/components/design/section-gap'
import {
  DesignCard,
  DesignCardContent,
  DesignCardDescription,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { DesignInput } from '@/components/design/DesignInput'
import { DesignOptionMenu } from '@/components/design/DesignOptionMenu'
import { DesignSwitch, type DesignSwitchOption } from '@/components/design/DesignSwitch'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import { Label } from '@/components/ui/label'
import {
  LAB_MAX_BLOCKS_PER_MINE,
  LAB_MIN_BLOCKS_PER_MINE,
} from '@/workers/lab-api'
import type { LabEntityRecord } from '@/workers/lab-api'
import { formatLabEntityMineOptionLabel } from '@/lib/lab/lab-entity-keys'
import { LabOwnerType } from '@/lib/lab/lab-owner-type'
import { useFeatureStore } from '@/stores/featureStore'
import { useRequireUnlockedWallet } from '@/hooks/useRequireUnlockedWallet'
import type { WalletStatus } from '@/stores/walletStore'
import { walletIsUnlockedOrSyncing } from '@/lib/wallet/wallet-unlocked-status'

const OWNER_TYPE_OPTIONS: readonly DesignSwitchOption<LabOwnerType>[] = [
  { value: LabOwnerType.LabEntity, label: 'Lab entity' },
  { value: LabOwnerType.Wallet, label: 'Wallet' },
]

function mineButtonLabel(mineCount: string, mining: boolean): string {
  if (mining) return 'Mining...'
  const parsedCount = Number.parseInt(mineCount, 10)
  if (parsedCount === 1) return 'Mine block'
  return 'Mine blocks'
}

function frameOwnerTypeOption(
  option: DesignSwitchOption<LabOwnerType>,
  optionButton: ReactNode,
) {
  if (option.value === LabOwnerType.LabEntity) {
    return (
      <InfomodeWrapper
        infoId="lab-owner-type-name-button"
        infoTitle="Lab entity"
        infoText="Lab entities are simulated participants with a BIP39-backed descriptor wallet stored in plaintext in the lab database—use them for “Alice”, “Bob”, etc., without touching your real wallet."
        className="w-full"
      >
        {optionButton}
      </InfomodeWrapper>
    )
  }
  return (
    <InfomodeWrapper
      infoId="lab-owner-type-wallet-button"
      infoTitle="Wallet"
      infoText="Mining rewards go straight to your loaded wallet’s active receive address (you must be unlocked). Use this when you want the lab chain to fund the same wallet you use elsewhere in Bitcoin Codex for practice sends and sync."
      className="w-full"
    >
      {optionButton}
    </InfomodeWrapper>
  )
}

export function LabBlocksCard({
  blockCount,
  mineCount,
  setMineCount,
  ownerType,
  setOwnerType,
  entities,
  selectedLabEntityId,
  setSelectedLabEntityId,
  mining,
  onMine,
  walletStatus,
  currentAddress,
  activeWallet,
}: {
  blockCount: number
  mineCount: string
  setMineCount: (mineCount: string) => void
  ownerType: LabOwnerType
  setOwnerType: (ownerType: LabOwnerType) => void
  entities: readonly LabEntityRecord[]
  selectedLabEntityId: number | null
  setSelectedLabEntityId: (id: number | null) => void
  mining: boolean
  onMine: () => void
  walletStatus: WalletStatus
  currentAddress: string | null
  activeWallet: { name: string } | undefined
}) {
  const isSegwitAddressesEnabled = useFeatureStore((featureState) => featureState.isSegwitAddressesEnabled)
  const { runWhenUnlocked, unlockDialog } = useRequireUnlockedWallet()
  const livingEntities = entities.filter((entity) => !entity.isDead)
  const noLivingEntities =
    ownerType === LabOwnerType.LabEntity && livingEntities.length === 0
  const walletUnlocked = walletIsUnlockedOrSyncing(walletStatus)

  const handleMineClick = () => {
    if (ownerType === LabOwnerType.Wallet) {
      runWhenUnlocked(onMine)
      return
    }
    onMine()
  }

  return (
    <InfomodeWrapper
      infoId="lab-currently-mined-block-card"
      infoTitle="Currently mined block (lab)"
      infoText="This simulates a single miner extending the lab chain—no proof of work, just the same block and coinbase structure as real Bitcoin for learning. Choose how many blocks to append, who receives the subsidy, then mine. Blocks are cryptographically structured like mainnet but exist only inside this app."
      className="rounded-xl"
    >
      <DesignCard>
        <DesignCardHeader>
          <DesignCardTitle>Mine Blocks</DesignCardTitle>
          <DesignCardDescription>
            Let a Lab entity mine a block, or mine one yourself, so you get the mining reward
            directly into your simulated Labnet wallet. In this Lab mining is instant, generates
            simulated Labnet coins, and processes transactions in the mempool.
          </DesignCardDescription>
        </DesignCardHeader>
        <DesignCardContent className={sectionGapClassName}>
          <div className="flex flex-col gap-4">
          <div className="space-y-2">
            <Label>
              <InfomodeWrapper
                as="span"
                infoId="lab-owner-type-label"
                infoTitle="Owner type"
                infoText="Decides who receives the freshly mined lab coins. “Lab entity” credits a simulated participant with a local descriptor wallet (plaintext in the lab DB). “Wallet” sends the reward to your unlocked Bitcoin Codex wallet’s receive address (your real seed, encrypted)."
              >
                Owner type
              </InfomodeWrapper>
            </Label>
            <DesignSwitch
              aria-label="Owner type"
              value={ownerType}
              onValueChange={setOwnerType}
              options={OWNER_TYPE_OPTIONS}
              frameOption={frameOwnerTypeOption}
            />
          </div>
          {ownerType === LabOwnerType.Wallet ? (
            <div className="space-y-2">
              <Label htmlFor="target-address">Target address (active wallet)</Label>
              {walletUnlocked ? (
                <DesignInput
                  id="target-address"
                  type="text"
                  leadingIcon={Wallet}
                  value={currentAddress ?? ''}
                  readOnly
                  className="design-type-addresses min-w-[200px]"
                />
              ) : (
                <DesignCardDescription className="py-2">
                  Unlock wallet to mine to it
                </DesignCardDescription>
              )}
            </div>
          ) : noLivingEntities ? (
            <DesignCardDescription>
              Create at least one living lab entity on the{' '}
              <Link to="/lab/control" className="design-type-emphasis underline">
                Control
              </Link>{' '}
              page before mining here.
            </DesignCardDescription>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="lab-entity-mine-select">
                <InfomodeWrapper
                  as="span"
                  infoId="lab-entity-mine-select-label"
                  infoTitle="Lab entity"
                  infoText="Coinbase rewards are paid to this entity’s current receive address. Dead entities are not listed."
                >
                  Lab entity
                </InfomodeWrapper>
              </Label>
              <DesignOptionMenu
                id="lab-entity-mine-select"
                className="w-full max-w-md"
                ariaLabel="Lab entity"
                value={selectedLabEntityId == null ? '' : String(selectedLabEntityId)}
                options={livingEntities.map((entity) => ({
                  value: String(entity.labEntityId),
                  label: formatLabEntityMineOptionLabel(entity, isSegwitAddressesEnabled),
                }))}
                onValueChange={(entityId) => setSelectedLabEntityId(Number(entityId))}
              />
            </div>
          )}
          {ownerType === LabOwnerType.Wallet && activeWallet && (
            <DesignCardDescription>Mining to: {activeWallet.name}</DesignCardDescription>
          )}
          <div className="space-y-2">
            <Label htmlFor="mine-count">Number of blocks</Label>
            <DesignInput
              id="mine-count"
              type="number"
              leadingIcon={Hash}
              min={LAB_MIN_BLOCKS_PER_MINE}
              max={LAB_MAX_BLOCKS_PER_MINE}
              value={mineCount}
              onChange={(e) => setMineCount(e.target.value)}
              className="w-24"
            />
          </div>
          <InfomodeWrapper
            infoId="lab-mine-blocks-button"
            infoTitle="Mine blocks"
            infoText="Runs the lab miner for the number of blocks you entered. Each block can pay coinbase to your chosen target, creating spendable test coins instantly—no electricity, no real network, just a teaching sandbox."
          >
            <DesignButton
              onClick={handleMineClick}
              disabled={
                mining ||
                noLivingEntities ||
                (ownerType === LabOwnerType.Wallet &&
                  walletUnlocked &&
                  (!currentAddress || !activeWallet))
              }
            >
              {mineButtonLabel(mineCount, mining)}
            </DesignButton>
          </InfomodeWrapper>
          {unlockDialog}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <DesignCardDescription>
              Chain height (blocks mined): {blockCount}
            </DesignCardDescription>
            <DesignButton appearance="tertiary" asChild>
              <Link to="/lab/block/current" preload={false}>
                Current template
              </Link>
            </DesignButton>
          </div>
        </DesignCardContent>
      </DesignCard>
    </InfomodeWrapper>
  )
}
