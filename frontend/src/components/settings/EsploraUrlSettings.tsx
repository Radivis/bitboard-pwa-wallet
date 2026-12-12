import { Globe } from 'lucide-react'
import { NETWORK_LABELS } from '@/stores/walletStore'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import { DesignButton } from '@/components/design/DesignButton'
import { sectionGapClassName } from '@/components/design/section-gap'
import { DesignCheckbox } from '@/components/design/DesignCheckbox'
import {
  DesignCard,
  DesignCardContent,
  DesignCardDescription,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { DesignInput, type InputNotification } from '@/components/design/DesignInput'
import { Label } from '@/components/ui/label'
import { DesignBadge } from '@/components/design/DesignBadge'
import { shouldWarnEsploraNotWhitelisted } from '@/lib/esplora/esplora-service-whitelist'
import { EMPTY_ESPLORA_FALLBACK_URL_MESSAGE } from '@/lib/esplora/esplora-fallback-settings'
import { useEsploraEndpointSettings } from '@/hooks/useEsploraEndpointSettings'

export function EsploraUrlSettings() {
  const {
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
    isCustom,
    savedFallbackUrl,
    fallbackUrlIsEmpty,
    primaryChainError,
    primaryChainWarning,
    fallbackChainError,
    fallbackChainWarning,
    isSaving,
    saveEndpoint,
  } = useEsploraEndpointSettings()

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
            {isCustom && <DesignBadge>Custom</DesignBadge>}
          </div>
          <DesignCardDescription>
            Network-specific: changing network will use the endpoint configured for
            that network.
          </DesignCardDescription>
        </DesignCardHeader>
        <DesignCardContent className="gap-3">
          <div className={`flex flex-col ${sectionGapClassName}`}>
          <div className="space-y-3">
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
              disabled={isSaving}
              aria-invalid={primaryChainError != null || undefined}
              aria-describedby={
                primaryChainError != null
                  ? 'esplora-primary-chain-error'
                  : primaryChainWarning != null
                    ? 'esplora-primary-chain-warning'
                    : undefined
              }
              notifications={endpointNotifications({
                error: primaryChainError,
                errorId: 'esplora-primary-chain-error',
                warning: primaryChainWarning,
                warningId: 'esplora-primary-chain-warning',
              })}
            />
          </div>
          </div>
          {fallbackNetwork && (
            <div className="space-y-2">
              <Label htmlFor="esplora-fallback-url">Fallback endpoint</Label>
              <DesignInput
                id="esplora-fallback-url"
                leadingIcon={Globe}
                value={fallbackEditUrl}
                resetTo={savedFallbackUrl}
                onChange={(e) => setFallbackEditUrl(e.target.value)}
                placeholder={defaultFallbackUrl}
                disabled={isSaving}
                aria-invalid={fallbackUrlIsEmpty || fallbackChainError != null || undefined}
                aria-describedby={fallbackFieldDescribedBy({
                  empty: fallbackUrlIsEmpty,
                  chainError: fallbackChainError != null,
                  chainWarning: fallbackChainWarning != null,
                })}
                notifications={fallbackEndpointNotifications({
                  empty: fallbackUrlIsEmpty,
                  chainError: fallbackChainError,
                  chainWarning: fallbackChainWarning,
                })}
              />
              <label className="design-type-regular flex items-center gap-2">
                <DesignCheckbox
                  checked={useFallback}
                  disabled={isSaving}
                  onChange={(event) => setUseFallback(event.target.checked)}
                />
                Use fallback
              </label>
            </div>
          )}
          </div>
          <div className="flex gap-2">
            <DesignButton
              type="button"
              onClick={saveEndpoint}
              disabled={isSaving || fallbackChainError != null || primaryChainError != null}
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

function endpointNotifications(fields: {
  error: string | null
  errorId: string
  warning: string | null
  warningId: string
}): InputNotification[] {
  const notifications: InputNotification[] = []
  if (fields.error != null) {
    notifications.push({ type: 'error', id: fields.errorId, message: fields.error })
  }
  if (fields.warning != null) {
    notifications.push({ type: 'warning', id: fields.warningId, message: fields.warning })
  }
  return notifications
}

function fallbackEndpointNotifications(fields: {
  empty: boolean
  chainError: string | null
  chainWarning: string | null
}): InputNotification[] {
  const error = fields.empty ? EMPTY_ESPLORA_FALLBACK_URL_MESSAGE : fields.chainError
  const errorId = fields.empty ? 'esplora-fallback-empty-error' : 'esplora-fallback-chain-error'
  return endpointNotifications({
    error,
    errorId,
    warning: fields.chainWarning,
    warningId: 'esplora-fallback-chain-warning',
  })
}
