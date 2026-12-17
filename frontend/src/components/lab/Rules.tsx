import { useEffect, useState } from 'react'
import { Pickaxe, Weight } from 'lucide-react'
import { DesignButton } from '@/components/design/DesignButton'
import {
  DesignCard,
  DesignCardContent,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { DesignInput } from '@/components/design/DesignInput'
import { Label } from '@/components/ui/label'
import { useLabChainStateQuery } from '@/hooks/useLabChainStateQuery'
import {
  useLabSetBlockWeightLimitMutation,
  useLabSetMinerSubsidySatsMutation,
} from '@/hooks/useLabMutations'
import {
  LAB_DEFAULT_BLOCK_WEIGHT_UNITS,
  LAB_DEFAULT_MINER_SUBSIDY_SATS,
  LAB_MAX_BLOCKS_PER_MINE,
  LAB_MIN_BLOCK_WEIGHT_UNITS,
  normalizeMinerSubsidySats,
} from '@/workers/lab-api'

export function LabRulesCard() {
  const { data: labState } = useLabChainStateQuery()
  const setLimit = useLabSetBlockWeightLimitMutation()
  const setMinerSubsidy = useLabSetMinerSubsidySatsMutation()
  const [draftLimitWu, setDraftLimitWu] = useState(
    String(LAB_DEFAULT_BLOCK_WEIGHT_UNITS),
  )
  const [draftSubsidySats, setDraftSubsidySats] = useState(
    String(LAB_DEFAULT_MINER_SUBSIDY_SATS),
  )
  const persistedSubsidySats = labState?.minerSubsidySats

  useEffect(() => {
    if (labState != null) {
      setDraftLimitWu(String(labState.blockWeightLimit))
    }
  }, [labState])

  useEffect(() => {
    if (persistedSubsidySats == null) return
    setDraftSubsidySats(String(persistedSubsidySats))
  }, [persistedSubsidySats])

  const currentSubsidySats =
    labState?.minerSubsidySats ?? LAB_DEFAULT_MINER_SUBSIDY_SATS

  function applyHalfSubsidy() {
    const next = Math.max(0, Math.floor(currentSubsidySats / 2))
    setMinerSubsidy.mutate(next)
  }

  function saveSubsidyFromDraft() {
    const parsed = Number.parseInt(draftSubsidySats.trim(), 10)
    if (!Number.isFinite(parsed)) return
    const normalized = normalizeMinerSubsidySats(parsed)
    setMinerSubsidy.mutate(normalized, {
      onSuccess: () => {
        setDraftSubsidySats(String(normalized))
      },
    })
  }

  return (
    <>
      <ul className="design-type-regular space-y-3">
        <li>
          <strong>No Proof of Work.</strong> In the lab, new blocks are created by clicking
          &quot;Mine blocks&quot;. On mainnet, miners must solve a cryptographic puzzle
          (Proof of Work) to produce a valid block. You can mine at most{' '}
          {LAB_MAX_BLOCKS_PER_MINE} blocks per click so the app stays responsive; run mining
          again if you need more height.
        </li>
        <li>
          <strong>Immediate coinbase spendability.</strong> Newly mined coins can be spent
          immediately in the lab. On mainnet, coinbase outputs require 100 confirmations
          before they can be spent.
        </li>
        <li>
          <strong>Mempool first.</strong> New transactions enter the mempool and stay there
          until a block is mined. Mining a block includes mempool transactions and confirms
          them.
        </li>
        <li>
          <strong>Block weight limit.</strong> Each block has a maximum total size for
          non-coinbase transactions, measured in weight units (WU), like Bitcoin&apos;s block
          weight. The minimum is {LAB_MIN_BLOCK_WEIGHT_UNITS} WU so a block can fit several
          typical transactions. The default numeric limit is intentionally tiny compared to
          mainnet so you can see congestion. Changing the limit below only affects{' '}
          <em>future</em> blocks; past blocks are unchanged. This cap applies only to
          non-coinbase transactions taken from the mempool: the{' '}
          <strong>coinbase transaction</strong> and the <strong>block header</strong> are not
          counted against this lab setting (the lab does not simulate Bitcoin&apos;s full
          network block weight for the entire serialized block).
        </li>
        <li>
          <strong>Miner subsidy.</strong> Each mined block creates new coins paid in the
          coinbase (plus transaction fees). You can set the subsidy to zero to simulate a
          distant future where issuance has ended and blocks are paid from fees only. The
          subsidy you set below applies only to <em>future</em> blocks; amounts already mined
          stay as they are.
        </li>
        <li>
          <strong>Transaction fees go to the miner.</strong> When a block is mined, all
          fees from the included transactions are added to the coinbase output, just like
          on mainnet.
        </li>
        <li>
          <strong>One spend per UTXO.</strong> Each UTXO can only be spent once in a
          block. If two mempool transactions try to spend the same UTXO (double-spend),
          the miner prefers the one with the higher fee rate (fee per virtual byte,
          vByte). Block space is still limited by weight units (WU) above; fee rate is a
          separate mempool tie-break. Equal fee rates are ordered deterministically by
          transaction id. The losing transaction is discarded from the mempool entirely.
        </li>
        <li>
          <strong>Balances reflect confirmed UTXOs only.</strong> Unconfirmed (mempool)
          spends do not reduce your balance until the block is mined. You can create
          conflicting transactions to observe this.
        </li>
      </ul>

      <DesignCard>
        <DesignCardHeader>
          <DesignCardTitle>Edit Lab rules</DesignCardTitle>
        </DesignCardHeader>
        <DesignCardContent className="gap-6">
          <form
            className="flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              const parsed = Number.parseInt(draftLimitWu.trim(), 10)
              if (!Number.isFinite(parsed) || parsed < LAB_MIN_BLOCK_WEIGHT_UNITS) return
              setLimit.mutate(parsed)
            }}
          >
            <Label htmlFor="lab-block-weight-units">Max non-coinbase weight units (WU) per block</Label>
            <div className="flex flex-wrap items-start gap-3">
              <DesignInput
                className="min-w-[12rem] flex-1"
                id="lab-block-weight-units"
                inputMode="numeric"
                leadingIcon={Weight}
                min={LAB_MIN_BLOCK_WEIGHT_UNITS}
                type="number"
                value={draftLimitWu}
                resetTo={String(LAB_DEFAULT_BLOCK_WEIGHT_UNITS)}
                onChange={(event) => setDraftLimitWu(event.target.value)}
              />
              <DesignButton disabled={setLimit.isPending} type="submit" appearance="secondary">
                Apply limit
              </DesignButton>
            </div>
          </form>

          <div className="flex flex-col gap-2">
            <Label htmlFor="lab-miner-subsidy-input">Miner subsidy (sats)</Label>
            <div className="flex flex-wrap items-start gap-3">
              <DesignInput
                className="min-w-[12rem] flex-1 tabular-nums"
                id="lab-miner-subsidy-input"
                inputMode="numeric"
                leadingIcon={Pickaxe}
                min={0}
                type="number"
                value={draftSubsidySats}
                resetTo={String(LAB_DEFAULT_MINER_SUBSIDY_SATS)}
                onChange={(event) => setDraftSubsidySats(event.target.value)}
              />
              <DesignButton
                disabled={setMinerSubsidy.isPending}
                onClick={() => {
                  saveSubsidyFromDraft()
                }}
                type="button"
                appearance="secondary"
              >
                Save new amount
              </DesignButton>
              <DesignButton
                onClick={() => {
                  applyHalfSubsidy()
                }}
                type="button"
                appearance="tertiary"
              >
                Half
              </DesignButton>
            </div>
          </div>
        </DesignCardContent>
      </DesignCard>
    </>
  )
}
