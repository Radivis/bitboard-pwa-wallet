import { BarkSessionGoneError } from '@/lib/bark/perform-bark-emergency-exit'
import { getBarkWorkerIfExists } from '@/workers/bark-factory'

/** The open Bark worker. Throws when teardown has already removed the session. */
export function requireExistingBarkWorker() {
  const worker = getBarkWorkerIfExists()
  if (worker == null) {
    throw new BarkSessionGoneError()
  }
  return worker
}
