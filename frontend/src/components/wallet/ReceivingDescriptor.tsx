import { useCallback, useEffect, useState } from 'react'
import { Copy, Eye, EyeOff } from 'lucide-react'
import { toast } from 'sonner'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import { DesignButton } from '@/components/design/DesignButton'
import { useCommittedExternalDescriptor } from '@/hooks/useCommittedExternalDescriptor'
import { CommittedDescriptorInfomodeContent } from '@/components/settings/CommittedDescriptorInfomodeContent'
import { LoadingSpinner } from '@/components/LoadingSpinner'
import { DesignCardDescription } from '@/components/design/DesignCard'


export function ReceivingDescriptor() {
  const query = useCommittedExternalDescriptor()
  const [descriptorVisible, setDescriptorVisible] = useState(false)

  useEffect(() => {
    setDescriptorVisible(false)
  }, [query.data])

  const handleRevealToggle = useCallback(() => {
    setDescriptorVisible((visible) => !visible)
  }, [])

  const handleCopy = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success('Descriptor copied to clipboard')
    } catch {
      toast.error('Failed to copy descriptor')
    }
  }, [])

  const handleCopyDescriptor = useCallback(() => {
    const descriptorText = query.data ?? ''
    if (descriptorText === '') return
    void handleCopy(descriptorText)
  }, [query.data, handleCopy])

  return (
    <InfomodeWrapper
      infoId="receive-receiving-descriptor"
      infoComponent={CommittedDescriptorInfomodeContent}
      className="min-w-0 space-y-2"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <p className="design-type-emphasis text-foreground">Receiving descriptor</p>
          {query.data ? (
            <DesignButton
              type="button"
              appearance="tertiary"
              className="h-12 w-12 shrink-0 px-0"
              onClick={handleRevealToggle}
              aria-label={
                descriptorVisible ? 'Hide receiving descriptor' : 'Show receiving descriptor'
              }
              aria-pressed={descriptorVisible}
              icon={
                descriptorVisible ? (
                  <EyeOff aria-hidden />
                ) : (
                  <Eye aria-hidden />
                )
              }
            />
          ) : null}
        </div>
        {query.data && descriptorVisible ? (
          <DesignButton
            type="button"
            appearance="tertiary"
            className="shrink-0 self-start sm:self-auto"
            onClick={handleCopyDescriptor}
            aria-label="Copy receiving descriptor"
            icon={<Copy aria-hidden />}
          >
            Copy
          </DesignButton>
        ) : null}
      </div>

      {query.isPending ? (
        <LoadingSpinner
          text="Loading descriptor…"
          className="flex-row items-center justify-start gap-2 py-1 [&_.animate-spin]:h-4 [&_.animate-spin]:w-4"
        />
      ) : query.isError ? (
        <DesignCardDescription>
          Could not load the descriptor. Try unlocking again or return after a moment.
        </DesignCardDescription>
      ) : query.data === null || query.data === '' ? (
        <DesignCardDescription>
          No saved descriptor for this network and address type yet.
        </DesignCardDescription>
      ) : descriptorVisible ? (
        <p className="design-type-addresses break-all text-muted-foreground">
          {query.data}
        </p>
      ) : (
        <p className="design-type-addresses min-w-0 select-none break-all text-muted-foreground/80">
          <span aria-hidden>{'•'.repeat(48)}</span>
          <span className="sr-only">
            Receiving descriptor hidden. Use the show button next to the label to reveal it.
          </span>
        </p>
      )}
    </InfomodeWrapper>
  )
}
