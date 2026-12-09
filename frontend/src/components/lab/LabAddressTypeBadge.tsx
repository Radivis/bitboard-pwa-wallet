import { DesignBadge } from '@/components/design/DesignBadge'
import { ADDRESS_TYPE_LABELS } from '@/stores/walletStore'
import { useFeatureStore } from '@/stores/featureStore'
import type { AddressType } from '@/lib/wallet/wallet-domain-types'

export function LabAddressTypeBadge({ addressType }: { addressType: AddressType }) {
  const isSegwitAddressesEnabled = useFeatureStore((featureState) => featureState.isSegwitAddressesEnabled)
  if (!isSegwitAddressesEnabled) return null
  return <DesignBadge>{ADDRESS_TYPE_LABELS[addressType]}</DesignBadge>
}
