import { BarkIcon } from '@/components/icons/BarkIcon'
import {
  BARK_SESSION_LOAD_ERROR_TILT_CLASS,
  barkSessionStatusClassName,
} from '@/components/bark/bark-session-status-layout'
import { DesignButton } from '@/components/design/DesignButton'
import { orchestrateBarkRetryLoad } from '@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator'
import { sanitizeErrorMessageForUi } from '@/lib/shared/sanitize-error-for-ui'
import { DesignCardDescription } from '@/components/design/DesignCard'


export function BarkSessionLoadError({
  errorMessage,
  embedded = false,
}: {
  errorMessage: string | null
  embedded?: boolean
}) {
  const sanitizedErrorMessage = sanitizeErrorMessageForUi(errorMessage ?? '')

  return (
    <div className={barkSessionStatusClassName(embedded)} data-testid="bark-session-load-error">
      <BarkIcon
        className={`size-24 ${BARK_SESSION_LOAD_ERROR_TILT_CLASS} text-red-600 dark:text-red-500`}
      />
      <h1 className="design-type-screen-heading">Bark session could not be established</h1>
      {sanitizedErrorMessage !== '' ? (
        <DesignCardDescription className="max-w-xl" data-testid="bark-session-load-error-message">
          {sanitizedErrorMessage}
        </DesignCardDescription>
      ) : null}
      <DesignButton
        type="button"
        appearance="secondary"
        onClick={() => {
          void orchestrateBarkRetryLoad()
        }}
      >
        Retry
      </DesignButton>
    </div>
  )
}
