import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  getCommittedNetworkMode,
  selectCommittedNetworkMode,
  useWalletStore,
  type NetworkMode,
} from '@/stores/walletStore'
import { DEFAULT_ESPLORA_URLS } from '@/lib/wallet/bitcoin-utils'
import { loadCustomEsploraUrl } from '@/lib/wallet/wallet-utils'
import {
  EsploraEndpointChainRejection,
  isEsploraEndpointChainNetwork,
  knownFallbackChainMismatch,
} from '@/lib/esplora/esplora-fallback-chain'
import {
  DEFAULT_ESPLORA_FALLBACK_URLS,
  isEsploraFallbackNetwork,
  loadEsploraFallbackPreference,
  saveEsploraEndpointData,
  type EsploraFallbackPreference,
} from '@/lib/esplora/esplora-fallback-settings'
import { errorMessage } from '@/lib/shared/utils'
import { notifyWalletDataMayHaveChangedAfterCommit } from '@/lib/wallet/wallet-cross-tab-sync'
import { WALLET_DB_QUERY_KEY_ROOT } from '@/lib/wallet/wallet-query-key-root'

/** Shown when the header network changes while an endpoint save is still in flight. */
export const ESPLORA_ENDPOINT_SAVE_NETWORK_CHANGED_MESSAGE =
  'The network changed while saving the Esplora endpoint. Nothing was saved.'

export const customEsploraUrlQueryKey = (networkMode: NetworkMode) =>
  [...WALLET_DB_QUERY_KEY_ROOT, 'customEsploraUrl', networkMode] as const

export const esploraFallbackPreferenceQueryKey = (networkMode: NetworkMode) =>
  [...WALLET_DB_QUERY_KEY_ROOT, 'esploraFallback', networkMode] as const

const EMPTY_FALLBACK_PREFERENCE: EsploraFallbackPreference = {
  url: null,
  enabled: false,
}

type EsploraChainNotice = {
  url: string
  tone: 'error' | 'warning'
  message: string
}

function noticeMatchingDraft(
  notice: EsploraChainNotice | null,
  draftUrl: string,
): EsploraChainNotice | null {
  if (notice == null || notice.url === draftUrl.trim()) return notice
  return null
}

function chainFieldMessages(
  knownMismatch: string | null,
  notice: EsploraChainNotice | null,
): { error: string | null; warning: string | null } {
  const error = knownMismatch ?? (notice?.tone === 'error' ? notice.message : null)
  const warning = error == null && notice?.tone === 'warning' ? notice.message : null
  return { error, warning }
}

function knownPrimaryChainError(
  networkMode: NetworkMode,
  trimmedPrimaryUrl: string,
): string | null {
  if (!isEsploraEndpointChainNetwork(networkMode) || trimmedPrimaryUrl === '') return null
  return knownFallbackChainMismatch(trimmedPrimaryUrl, networkMode)
}

function knownFallbackChainError(
  networkMode: NetworkMode,
  trimmedFallbackUrl: string,
): string | null {
  if (!isEsploraFallbackNetwork(networkMode) || trimmedFallbackUrl === '') return null
  return knownFallbackChainMismatch(trimmedFallbackUrl, networkMode)
}

/**
 * Stored Esplora endpoint rows, the settings-card drafts, chain notices, and the save mutation.
 */
export function useEsploraEndpointSettings() {
  const networkMode = useWalletStore(selectCommittedNetworkMode)
  const queryClient = useQueryClient()
  const defaultUrl = DEFAULT_ESPLORA_URLS[networkMode]
  const fallbackNetwork = isEsploraFallbackNetwork(networkMode)
  const defaultFallbackUrl = fallbackNetwork ? DEFAULT_ESPLORA_FALLBACK_URLS[networkMode] : ''

  const { data: storedCustomUrl } = useQuery({
    queryKey: customEsploraUrlQueryKey(networkMode),
    queryFn: () => loadCustomEsploraUrl(networkMode),
  })

  const { data: storedFallback } = useQuery({
    queryKey: esploraFallbackPreferenceQueryKey(networkMode),
    queryFn: () => loadEsploraFallbackPreference(networkMode),
  })

  const [editUrl, setEditUrl] = useState(defaultUrl)
  const [fallbackEditUrl, setFallbackEditUrl] = useState(defaultFallbackUrl)
  const [useFallback, setUseFallback] = useState(false)
  const [probeNotice, setProbeNotice] = useState<EsploraChainNotice | null>(null)
  const [primaryProbeNotice, setPrimaryProbeNotice] = useState<EsploraChainNotice | null>(null)

  useEffect(() => {
    setEditUrl(storedCustomUrl ?? defaultUrl)
  }, [storedCustomUrl, defaultUrl])

  useEffect(() => {
    const preference = storedFallback ?? EMPTY_FALLBACK_PREFERENCE
    setFallbackEditUrl(preference.url ?? defaultFallbackUrl)
    setUseFallback(preference.enabled)
  }, [storedFallback, defaultFallbackUrl])

  useEffect(() => {
    setProbeNotice(null)
    setPrimaryProbeNotice(null)
  }, [networkMode])

  useEffect(() => {
    setProbeNotice((current) => noticeMatchingDraft(current, fallbackEditUrl))
  }, [fallbackEditUrl])

  useEffect(() => {
    setPrimaryProbeNotice((current) => noticeMatchingDraft(current, editUrl))
  }, [editUrl])

  const trimmedFallbackUrl = fallbackEditUrl.trim()
  const trimmedPrimaryUrl = editUrl.trim()
  const primaryChain = chainFieldMessages(
    knownPrimaryChainError(networkMode, trimmedPrimaryUrl),
    noticeMatchingDraft(primaryProbeNotice, trimmedPrimaryUrl),
  )
  const fallbackChain = chainFieldMessages(
    knownFallbackChainError(networkMode, trimmedFallbackUrl),
    noticeMatchingDraft(probeNotice, trimmedFallbackUrl),
  )

  const saveMutation = useMutation({
    mutationFn: async () => {
      const networkAtSaveStart = getCommittedNetworkMode()
      const saved = await saveEsploraEndpointData(
        {
          network: networkAtSaveStart,
          primaryUrl: editUrl,
          fallbackUrl: fallbackEditUrl,
          useFallback,
        },
        {
          confirmSelectedNetworkUnchanged: () => {
            if (getCommittedNetworkMode() === networkAtSaveStart) return
            throw new Error(ESPLORA_ENDPOINT_SAVE_NETWORK_CHANGED_MESSAGE)
          },
        },
      )
      return { networkAtSaveStart, saved }
    },
    onSuccess: async ({ networkAtSaveStart, saved }) => {
      if (getCommittedNetworkMode() !== networkAtSaveStart) {
        toast.error(ESPLORA_ENDPOINT_SAVE_NETWORK_CHANGED_MESSAGE)
        return
      }
      queryClient.setQueryData(customEsploraUrlQueryKey(networkAtSaveStart), saved.primaryUrl)
      queryClient.setQueryData(esploraFallbackPreferenceQueryKey(networkAtSaveStart), {
        url: saved.fallbackUrl,
        enabled: saved.useFallback,
      })
      await queryClient.invalidateQueries({
        queryKey: customEsploraUrlQueryKey(networkAtSaveStart),
        refetchType: 'none',
      })
      await queryClient.invalidateQueries({
        queryKey: esploraFallbackPreferenceQueryKey(networkAtSaveStart),
        refetchType: 'none',
      })
      notifyWalletDataMayHaveChangedAfterCommit()
      if (saved.primaryChainWarning != null) {
        setPrimaryProbeNotice({
          url: editUrl.trim(),
          tone: 'warning',
          message: saved.primaryChainWarning,
        })
      } else {
        setPrimaryProbeNotice(null)
      }
      if (saved.fallbackChainWarning != null) {
        setProbeNotice({
          url: fallbackEditUrl.trim(),
          tone: 'warning',
          message: saved.fallbackChainWarning,
        })
      } else {
        setProbeNotice(null)
      }
      toast.success('Esplora endpoint saved')
    },
    onError: (err: unknown) => {
      const message = errorMessage(err) || 'Failed to save endpoint'
      if (err instanceof EsploraEndpointChainRejection) {
        const notice = {
          url: err.endpointField === 'primary' ? editUrl.trim() : fallbackEditUrl.trim(),
          tone: 'error' as const,
          message,
        }
        if (err.endpointField === 'primary') setPrimaryProbeNotice(notice)
        else setProbeNotice(notice)
        return
      }
      toast.error(message)
    },
  })

  return {
    networkMode,
    defaultUrl,
    fallbackNetwork,
    defaultFallbackUrl,
    editUrl,
    setEditUrl,
    fallbackEditUrl,
    setFallbackEditUrl,
    useFallback,
    setUseFallback,
    isCustom: storedCustomUrl != null,
    savedFallbackUrl: storedFallback?.url ?? defaultFallbackUrl,
    fallbackUrlIsEmpty: fallbackNetwork && trimmedFallbackUrl === '',
    primaryChainError: primaryChain.error,
    primaryChainWarning: primaryChain.warning,
    fallbackChainError: fallbackChain.error,
    fallbackChainWarning: fallbackChain.warning,
    isSaving: saveMutation.isPending,
    saveEndpoint: () => saveMutation.mutate(),
  }
}
