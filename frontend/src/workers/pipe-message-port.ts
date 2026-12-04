function remember(value: object, seen: WeakSet<object>): boolean {
  if (seen.has(value)) return false
  seen.add(value)
  return true
}

/**
 * Collects buffers and ports that must be transferred again.
 * A pipe that copies them throws, because Comlink already detached the originals.
 */
export function collectTransferables(
  value: unknown,
  found: Set<Transferable>,
  seen: WeakSet<object> = new WeakSet(),
): void {
  if (value == null || typeof value !== 'object') return
  if (!remember(value, seen)) return
  if (value instanceof ArrayBuffer || value instanceof MessagePort) {
    found.add(value)
    return
  }
  if (ArrayBuffer.isView(value)) {
    found.add(value.buffer)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectTransferables(item, found, seen)
    return
  }
  for (const nested of Object.values(value)) {
    collectTransferables(nested, found, seen)
  }
}

function transferablesFor(event: MessageEvent): Transferable[] {
  const found = new Set<Transferable>()
  collectTransferables(event.data, found)
  for (const port of event.ports) found.add(port)
  return [...found]
}

function forwardMessage(event: MessageEvent, destination: MessagePort): void {
  const transfer = transferablesFor(event)
  if (transfer.length > 0) {
    destination.postMessage(event.data, transfer)
    return
  }
  destination.postMessage(event.data)
}

/**
 * Forwards both directions. `stop` closes only `childPort`.
 * `pagePort` stays open so a later child can be attached to the same page proxy.
 */
export function pipeMessagePorts(pagePort: MessagePort, childPort: MessagePort): () => void {
  const toChild = (event: MessageEvent) => forwardMessage(event, childPort)
  const toPage = (event: MessageEvent) => forwardMessage(event, pagePort)
  pagePort.addEventListener('message', toChild)
  childPort.addEventListener('message', toPage)
  pagePort.start()
  childPort.start()
  return () => {
    pagePort.removeEventListener('message', toChild)
    childPort.removeEventListener('message', toPage)
    childPort.close()
  }
}
