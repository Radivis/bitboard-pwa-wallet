import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BitcoinAmountDisplay } from '@/components/BitcoinAmountDisplay'
import { ReviewInputUtxoList } from '@/components/wallet/send/ReviewInputUtxoList'
import { useManualUtxoSelectionRebuild } from '@/hooks/useManualUtxoSelectionRebuild'
import {
  isManualUtxoSelectionSufficient,
  moveUtxoToAvailable,
  moveUtxoToSelected,
  splitUtxosBySelection,
  sumReviewUtxoAmountSats,
} from '@/lib/wallet/manual-utxo-selection'
import type { ReviewInputUtxo } from '@/workers/crypto-api'
import { DesignCardDescription } from '@/components/design/DesignCard'
import { DesignSwitch, type DesignSwitchOption } from '@/components/design/DesignSwitch'
import { sectionGapClassName } from '@/components/design/section-gap'

type ManualUtxoSelectionValue = 'off' | 'on'

const MANUAL_UTXO_SELECTION_OPTIONS: readonly DesignSwitchOption<ManualUtxoSelectionValue>[] = [
  { value: 'off', label: 'Off' },
  { value: 'on', label: 'On' },
]


export function ManualUtxoSelectionSection({
  amountSats,
  reviewFeeSats,
  selectedInputUtxos,
  onLoadAllWalletUtxos,
  onRebuildWithSelectedUtxos,
  onRevertToAutoSelection,
  onManualSelectionStateChange,
}: {
  amountSats: number
  reviewFeeSats: number | null
  selectedInputUtxos: ReviewInputUtxo[]
  onLoadAllWalletUtxos: () => Promise<ReviewInputUtxo[]>
  onRebuildWithSelectedUtxos: (selected: ReviewInputUtxo[]) => Promise<void>
  onRevertToAutoSelection: () => Promise<void>
  onManualSelectionStateChange: (state: {
    manualSelectionEnabled: boolean
    confirmBlocked: boolean
  }) => void
}) {
  const [manualSelectionEnabled, setManualSelectionEnabled] = useState(false)
  const [availableUtxos, setAvailableUtxos] = useState<ReviewInputUtxo[]>([])
  const [localSelectedUtxos, setLocalSelectedUtxos] = useState<ReviewInputUtxo[]>(
    selectedInputUtxos,
  )
  const [selectionRevision, setSelectionRevision] = useState(0)
  const onManualSelectionStateChangeRef = useRef(onManualSelectionStateChange)
  const lastNotifiedManualSelectionStateRef = useRef<{
    manualSelectionEnabled: boolean
    confirmBlocked: boolean
  } | null>(null)

  onManualSelectionStateChangeRef.current = onManualSelectionStateChange

  const { isRebuildPending, isRebuildError, resetRebuild } = useManualUtxoSelectionRebuild({
    manualSelectionEnabled,
    localSelectedUtxos,
    selectionRevision,
    onRebuildWithSelectedUtxos,
  })

  useEffect(() => {
    if (!manualSelectionEnabled) {
      setLocalSelectedUtxos(selectedInputUtxos)
    }
  }, [manualSelectionEnabled, selectedInputUtxos])

  const selectedSumSats = useMemo(
    () => sumReviewUtxoAmountSats(localSelectedUtxos),
    [localSelectedUtxos],
  )

  const selectionSufficient = isManualUtxoSelectionSufficient(
    selectedSumSats,
    amountSats,
    reviewFeeSats,
  )

  const confirmBlocked =
    manualSelectionEnabled &&
    (isRebuildPending ||
      isRebuildError ||
      !selectionSufficient ||
      localSelectedUtxos.length === 0)

  useEffect(() => {
    const nextState = { manualSelectionEnabled, confirmBlocked }
    const previousState = lastNotifiedManualSelectionStateRef.current
    if (
      previousState != null &&
      previousState.manualSelectionEnabled === nextState.manualSelectionEnabled &&
      previousState.confirmBlocked === nextState.confirmBlocked
    ) {
      return
    }
    lastNotifiedManualSelectionStateRef.current = nextState
    onManualSelectionStateChangeRef.current(nextState)
  }, [manualSelectionEnabled, confirmBlocked])

  const handleManualToggle = useCallback(
    async (checked: boolean) => {
      if (checked) {
        const allWalletUtxos = await onLoadAllWalletUtxos()
        const split = splitUtxosBySelection(allWalletUtxos, selectedInputUtxos)
        setLocalSelectedUtxos(split.selected)
        setAvailableUtxos(split.available)
        setSelectionRevision(0)
        resetRebuild()
        setManualSelectionEnabled(true)
        return
      }

      setManualSelectionEnabled(false)
      setAvailableUtxos([])
      setSelectionRevision(0)
      resetRebuild()
      await onRevertToAutoSelection()
    },
    [onLoadAllWalletUtxos, onRevertToAutoSelection, resetRebuild, selectedInputUtxos],
  )

  const handleAddUtxo = useCallback(
    (utxo: ReviewInputUtxo) => {
      const next = moveUtxoToSelected(localSelectedUtxos, availableUtxos, utxo)
      setLocalSelectedUtxos(next.selected)
      setAvailableUtxos(next.available)
      setSelectionRevision((revision) => revision + 1)
    },
    [availableUtxos, localSelectedUtxos],
  )

  const handleRemoveUtxo = useCallback(
    (utxo: ReviewInputUtxo) => {
      const next = moveUtxoToAvailable(localSelectedUtxos, availableUtxos, utxo)
      setLocalSelectedUtxos(next.selected)
      setAvailableUtxos(next.available)
      setSelectionRevision((revision) => revision + 1)
    },
    [availableUtxos, localSelectedUtxos],
  )

  const showInsufficientSum =
    manualSelectionEnabled &&
    !isRebuildPending &&
    (isRebuildError || !selectionSufficient || localSelectedUtxos.length === 0)

  return (
    <div className={`flex flex-col ${sectionGapClassName}`}>
      <div className="flex flex-col gap-3">
      {manualSelectionEnabled ? (
        <div className="space-y-1">
          <div className="design-type-regular flex items-center justify-between gap-2">
            <DesignCardDescription className="inline">Selected inputs total</DesignCardDescription>
            <span className={showInsufficientSum ? 'text-[var(--design-status-error-foreground)]' : undefined}>
              <BitcoinAmountDisplay amountSats={selectedSumSats} size="sm" />
            </span>
          </div>
          {isRebuildPending ? (
            <DesignCardDescription>Updating fee…</DesignCardDescription>
          ) : null}
        </div>
      ) : null}

      <ReviewInputUtxoList
        inputUtxos={manualSelectionEnabled ? localSelectedUtxos : selectedInputUtxos}
        action={manualSelectionEnabled ? 'remove' : undefined}
        onAction={manualSelectionEnabled ? handleRemoveUtxo : undefined}
      />

      <div className="flex items-center justify-between gap-2">
        <span className="design-type-regular">Manual UTXO selection</span>
        <DesignSwitch
          aria-label="Manual UTXO selection"
          value={manualSelectionEnabled ? 'on' : 'off'}
          options={MANUAL_UTXO_SELECTION_OPTIONS}
          onValueChange={(next) => {
            const nextEnabled = next === 'on'
            if (nextEnabled !== manualSelectionEnabled) {
              void handleManualToggle(nextEnabled)
            }
          }}
        />
      </div>
      </div>

      {manualSelectionEnabled ? (
        <div>
            <p className="design-type-emphasis mb-2">Available UTXOs</p>
            {availableUtxos.length > 0 ? (
              <ReviewInputUtxoList
                inputUtxos={availableUtxos}
                action="add"
                onAction={handleAddUtxo}
              />
            ) : (
              <DesignCardDescription>No other UTXOs available.</DesignCardDescription>
            )}
        </div>
      ) : null}
    </div>
  )
}
