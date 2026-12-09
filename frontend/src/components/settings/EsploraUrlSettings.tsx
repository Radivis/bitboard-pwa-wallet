/* eslint-disable react-refresh/only-export-components -- settings block exports constants with the component */
import { useState, useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Globe } from 'lucide-react'
import { toast } from 'sonner'
import {
  useWalletStore,
  NETWORK_LABELS,
  selectCommittedNetworkMode,
  getCommittedNetworkMode,
  type NetworkMode,
} from '@/stores/walletStore'
import { DEFAULT_ESPLORA_URLS } from '@/lib/wallet/bitcoin-utils'
import { loadCustomEsploraUrl } from '@/lib/wallet/wallet-utils'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import { DesignButton } from '@/components/design/DesignButton'
import { DesignCheckbox } from '@/components/design/DesignCheckbox'
import {
  DesignCard,
  DesignCardContent,
  DesignCardDescription,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { DesignInput } from '@/components/design/DesignInput'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { shouldWarnEsploraNotWhitelisted } from '@/lib/esplora/esplora-service-whitelist'
import {
  EsploraEndpointChainRejection,
  isEsploraEndpointChainNetwork,
  knownFallbackChainMismatch,
} from '@/lib/esplora/esplora-fallback-chain'
import {
  DEFAULT_ESPLORA_FALLBACK_URLS,
  isEsploraFallbackNetwork,
  EMPTY_ESPLORA_FALLBACK_URL_MESSAGE,
  loadEsploraFallbackPreference,
  saveEsploraEndpointData,
  type EsploraFallbackPreference,
} from '@/lib/esplora/esplora-fallback-settings'

/** Shown when the header network changes while an endpoint save is still in flight. */
export const ESPLORA_ENDPOINT_SAVE_NETWORK_CHANGED_MESSAGE =
  'The network changed while saving the Esplora endpoint. Nothing was saved.'
import { errorMessage } from '@/lib/shared/utils'
import { notifyWalletDataMayHaveChangedAfterCommit } from '@/lib/wallet/wallet-cross-tab-sync'
import { WALLET_DB_QUERY_KEY_ROOT } from '@/lib/wallet/wallet-query-key-root'

export const customEsploraUrlQueryKey = (networkMode: NetworkMode) =>
  [...WALLET_DB_QUERY_KEY_ROOT, 'customEsploraUrl', networkMode] as const

export const esploraFallbackPreferenceQueryKey = (networkMode: NetworkMode) =>
  [...WALLET_DB_QUERY_KEY_ROOT, 'esploraFallback', networkMode] as const

const EMPTY_FALLBACK_PREFERENCE: EsploraFallbackPreference = {
  url: null,
  enabled: false,
}

type FallbackChainNotice = {
  url: string
  tone: 'error' | 'warning'
  message: string
}

export function EsploraUrlSettings() {
  /** Same committed network as the header network drawer. */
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
  const [probeNotice, setProbeNotice] = useState<FallbackChainNotice | null>(null)
  const [primaryProbeNotice, setPrimaryProbeNotice] = useState<FallbackChainNotice | null>(null)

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
    setProbeNotice((current) => {
      if (current == null || current.url === fallbackEditUrl.trim()) return current
      return null
    })
  }, [fallbackEditUrl])

  useEffect(() => {
    setPrimaryProbeNotice((current) => {
      if (current == null || current.url === editUrl.trim()) return current
      return null
    })
  }, [editUrl])

  const isCustom = storedCustomUrl != null
  const savedFallbackUrl = storedFallback?.url ?? defaultFallbackUrl
  const trimmedFallbackUrl = fallbackEditUrl.trim()
  const fallbackUrlIsEmpty = fallbackNetwork && trimmedFallbackUrl === ''
  const trimmedPrimaryUrl = editUrl.trim()
  const knownPrimaryChainMismatch =
    isEsploraEndpointChainNetwork(networkMode) && trimmedPrimaryUrl !== ''
      ? knownFallbackChainMismatch(trimmedPrimaryUrl, networkMode)
      : null
  const knownChainMismatch =
    fallbackNetwork && trimmedFallbackUrl !== ''
      ? knownFallbackChainMismatch(trimmedFallbackUrl, networkMode)
      : null
  const primaryProbeNoticeForDraft =
    primaryProbeNotice != null && primaryProbeNotice.url === trimmedPrimaryUrl
      ? primaryProbeNotice
      : null
  const primaryChainError =
    knownPrimaryChainMismatch ??
    (primaryProbeNoticeForDraft?.tone === 'error' ? primaryProbeNoticeForDraft.message : null)
  const primaryChainWarning =
    primaryChainError == null && primaryProbeNoticeForDraft?.tone === 'warning'
      ? primaryProbeNoticeForDraft.message
      : null
  const probeNoticeForDraft =
    probeNotice != null && probeNotice.url === trimmedFallbackUrl ? probeNotice : null
  const fallbackChainError =
    knownChainMismatch ??
    (probeNoticeForDraft?.tone === 'error' ? probeNoticeForDraft.message : null)
  const fallbackChainWarning =
    fallbackChainError == null && probeNoticeForDraft?.tone === 'warning'
      ? probeNoticeForDraft.message
      : null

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
      if (saved.chainWarning != null) {
        setProbeNotice({
          url: fallbackEditUrl.trim(),
          tone: 'warning',
          message: saved.chainWarning,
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

  const showNonWhitelistedEsploraWarning =
    (editUrl.trim() !== '' && shouldWarnEsploraNotWhitelisted(editUrl, networkMode)) ||
    (fallbackNetwork &&
      fallbackEditUrl.trim() !== '' &&
      shouldWarnEsploraNotWhitelisted(fallbackEditUrl, networkMode))

  return (
    <InfomodeWrapper
      infoId="settings-esplora-endpoint-card"
      infoTitle="Esplora endpoint"
      infoText="Bitcoin Codex uses an Esplora-style HTTP API to read blockchain data (balances, history) and to broadcast transactions. Each network can point at its own server URL. Most people keep the default; advanced users may enter their own node or a mirror they trust. On mainnet, testnet, and signet you can also save a fallback URL. It is used only after the primary endpoint fails, and only when Use fallback is checked."
      className="rounded-xl"
    >
      <DesignCard>
        <DesignCardHeader>
          <div className="flex items-center gap-2">
            <DesignCardTitle>
              <Globe className="h-5 w-5" />
              Esplora Endpoint for {NETWORK_LABELS[networkMode]}
            </DesignCardTitle>
            {isCustom && <Badge variant="secondary">Custom</Badge>}
          </div>
          <DesignCardDescription>
            Network-specific: changing network will use the endpoint configured for
            that network.
          </DesignCardDescription>
        </DesignCardHeader>
        <DesignCardContent className="space-y-3">
          {showNonWhitelistedEsploraWarning && (
            <div
              role="status"
              className="design-type-regular rounded-md border border-amber-600/50 bg-amber-50 px-3 py-2 text-amber-950 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-100"
              data-testid="esplora-non-whitelisted-warning"
            >
              This app runs in your browser. Endpoints that are not in Bitcoin Codex’s
              known public Esplora list may block cross-origin requests (CORS), so
              sync, full rescan, or broadcast can fail on the hosted build. Prefer a
              listed public Esplora mirror or run your own server with CORS enabled.
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="esplora-url">Endpoint URL</Label>
            <DesignInput
              id="esplora-url"
              leadingIcon={Globe}
              value={editUrl}
              resetTo={defaultUrl}
              onChange={(e) => setEditUrl(e.target.value)}
              placeholder={defaultUrl}
              disabled={saveMutation.isPending}
              aria-invalid={primaryChainError != null || undefined}
              aria-describedby={
                primaryChainError != null
                  ? 'esplora-primary-chain-error'
                  : primaryChainWarning != null
                    ? 'esplora-primary-chain-warning'
                    : undefined
              }
            />
            {primaryChainError != null && (
              <p
                id="esplora-primary-chain-error"
                role="alert"
                className="design-type-regular text-destructive"
              >
                {primaryChainError}
              </p>
            )}
            {primaryChainWarning != null && (
              <p
                id="esplora-primary-chain-warning"
                role="status"
                className="design-type-regular text-amber-800 dark:text-amber-200"
              >
                {primaryChainWarning}
              </p>
            )}
          </div>
          {fallbackNetwork && (
            <div className="space-y-2 border-t border-border pt-3">
              <Label htmlFor="esplora-fallback-url">Fallback endpoint</Label>
              <DesignInput
                id="esplora-fallback-url"
                leadingIcon={Globe}
                value={fallbackEditUrl}
                resetTo={savedFallbackUrl}
                onChange={(e) => setFallbackEditUrl(e.target.value)}
                placeholder={defaultFallbackUrl}
                disabled={saveMutation.isPending}
                aria-invalid={fallbackUrlIsEmpty || fallbackChainError != null || undefined}
                aria-describedby={fallbackFieldDescribedBy({
                  empty: fallbackUrlIsEmpty,
                  chainError: fallbackChainError != null,
                  chainWarning: fallbackChainWarning != null,
                })}
              />
              {fallbackUrlIsEmpty && (
                <p
                  id="esplora-fallback-empty-error"
                  role="alert"
                  className="design-type-regular text-destructive"
                >
                  {EMPTY_ESPLORA_FALLBACK_URL_MESSAGE}
                </p>
              )}
              {!fallbackUrlIsEmpty && fallbackChainError != null && (
                <p
                  id="esplora-fallback-chain-error"
                  role="alert"
                  className="design-type-regular text-destructive"
                >
                  {fallbackChainError}
                </p>
              )}
              {fallbackChainWarning != null && (
                <p
                  id="esplora-fallback-chain-warning"
                  role="status"
                  className="design-type-regular text-amber-800 dark:text-amber-200"
                >
                  {fallbackChainWarning}
                </p>
              )}
              <label className="design-type-regular flex items-center gap-2">
                <DesignCheckbox
                  checked={useFallback}
                  disabled={saveMutation.isPending}
                  onChange={(event) => setUseFallback(event.target.checked)}
                />
                Use fallback
              </label>
            </div>
          )}
          <div className="flex gap-2">
            <DesignButton
              type="button"
              onClick={() => saveMutation.mutate()}
              disabled={
                saveMutation.isPending ||
                fallbackChainError != null ||
                primaryChainError != null
              }
            >
              Save Endpoint Data
            </DesignButton>
          </div>
        </DesignCardContent>
      </DesignCard>
    </InfomodeWrapper>
  )
}

function fallbackFieldDescribedBy(fields: {
  empty: boolean
  chainError: boolean
  chainWarning: boolean
}): string | undefined {
  if (fields.empty) return 'esplora-fallback-empty-error'
  if (fields.chainError) return 'esplora-fallback-chain-error'
  if (fields.chainWarning) return 'esplora-fallback-chain-warning'
  return undefined
}
