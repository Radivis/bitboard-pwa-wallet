import type { BitcoinDisplayUnit } from '@/lib/wallet/bitcoin-display-unit'
import {
  BITCOIN_DISPLAY_UNITS,
  getPrefixedBitcoinDisplayUnitLabel,
} from '@/lib/wallet/bitcoin-display-unit'
import { DesignOptionMenu } from '@/components/design/DesignOptionMenu'
import { selectCommittedNetworkMode, useWalletStore } from '@/stores/walletStore'

export type BitcoinUnitSelectProps = {
  id?: string
  value: BitcoinDisplayUnit
  onChange: (unit: BitcoinDisplayUnit) => void
  disabled?: boolean
  className?: string
  'aria-label'?: string
  /** Opens the option list as soon as the control mounts. */
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
}

export function BitcoinUnitSelect({
  id,
  value,
  onChange,
  disabled,
  className,
  'aria-label': ariaLabel = 'Bitcoin amount unit',
  defaultOpen,
  onOpenChange,
}: BitcoinUnitSelectProps) {
  const networkMode = useWalletStore(selectCommittedNetworkMode)
  const options = BITCOIN_DISPLAY_UNITS.map((unit) => ({
    value: unit,
    label: getPrefixedBitcoinDisplayUnitLabel(unit, networkMode),
  }))

  return (
    <DesignOptionMenu
      id={id}
      value={value}
      options={options}
      onValueChange={onChange}
      ariaLabel={ariaLabel}
      className={className}
      disabled={disabled}
      defaultOpen={defaultOpen}
      onOpenChange={onOpenChange}
    />
  )
}
