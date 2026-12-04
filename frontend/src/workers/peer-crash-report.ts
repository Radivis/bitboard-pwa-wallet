/**
 * Crash notices from a hosted rail worker to the page.
 * The page does not own the child's `Worker` object, so it never sees `error` events.
 * The child posts a notice on its API port instead. Comlink ignores messages without an `id`.
 */

export const PEER_ERROR_KIND = 'peer-error'

const UNKNOWN_WORKER_ERROR = 'Unknown worker error'
const MESSAGE_DESERIALIZATION_FAILED = 'Message deserialization failed'

export type PeerErrorMessage = {
  kind: typeof PEER_ERROR_KIND
  message: string
}

function uncaughtErrorMessage(event: ErrorEvent): string {
  if (event.message) return event.message
  if (event.error instanceof Error) return event.error.message
  if (event.error != null) return String(event.error)
  return UNKNOWN_WORKER_ERROR
}

/** Child side. The error still reaches the child's console and the parent worker. */
export function reportUncaughtErrorsOn(scope: EventTarget, apiPort: MessagePort): void {
  scope.addEventListener('error', (event) => {
    const notice: PeerErrorMessage = {
      kind: PEER_ERROR_KIND,
      message: uncaughtErrorMessage(event as ErrorEvent),
    }
    apiPort.postMessage(notice)
  })
}

function isPeerErrorMessage(data: unknown): data is PeerErrorMessage {
  return (data as PeerErrorMessage | null)?.kind === PEER_ERROR_KIND
}

/** Page side. Reports child crash notices and replies the page cannot deserialize. */
export function watchPeerPortForCrashes(
  pagePort: MessagePort,
  onCrash: (message: string) => void,
): void {
  pagePort.addEventListener('message', (event) => {
    if (isPeerErrorMessage(event.data)) onCrash(event.data.message)
  })
  pagePort.addEventListener('messageerror', () => onCrash(MESSAGE_DESERIALIZATION_FAILED))
  pagePort.start()
}
