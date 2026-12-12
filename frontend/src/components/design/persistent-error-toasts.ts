import { toast } from 'sonner'

/** Error toasts stay until dismissed. An explicit duration on the call still wins. */
const PERSISTENT_ERROR_TOAST_DURATION = Number.POSITIVE_INFINITY

let errorToastDurationDefaultApplied = false

export function keepErrorToastsUntilDismissed(): void {
  if (errorToastDurationDefaultApplied) return
  errorToastDurationDefaultApplied = true

  const showErrorToast = toast.error.bind(toast)
  toast.error = (message, options) =>
    showErrorToast(message, {
      duration: PERSISTENT_ERROR_TOAST_DURATION,
      ...options,
    })
}
