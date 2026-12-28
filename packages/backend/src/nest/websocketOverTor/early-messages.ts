import { fromString as uint8ArrayFromString } from 'uint8arrays/from-string'
import type { DuplexWebSocket } from 'it-ws/duplex'

const toBytes = (data: unknown): Uint8Array | null => {
  if (typeof data === 'string') return uint8ArrayFromString(data)
  if (data instanceof Uint8Array) return data
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if ((data as any)?.constructor?.name === 'ArrayBuffer' && typeof (data as any)?.byteLength === 'number') {
    return new Uint8Array(data as ArrayBuffer)
  }
  return null
}

/**
 * Replaces the stream's source with one that has listened since this call.
 *
 * it-ws attaches its 'message' listener only when its source is first read.
 * A dial reads several async steps after 'open', and the remote sends its
 * connection-protector nonce as soon as it accepts. Over Tor that frame often
 * arrives together with the upgrade response, before the first read, and was
 * dropped: the dial then waited the whole upgrade timeout for a nonce that had
 * already come. Call this synchronously when the socket is created.
 */
export function listenFromCreation(stream: DuplexWebSocket): void {
  const socket = stream.socket
  const queue: Uint8Array[] = []
  let ended = false
  let failure: Error | undefined
  let wake: (() => void) | undefined

  const notify = () => {
    const resume = wake
    wake = undefined
    resume?.()
  }
  const onMessage = (event: { data: unknown }) => {
    const bytes = toBytes(event.data)
    if (bytes == null) return
    queue.push(bytes)
    notify()
  }
  const onClose = () => {
    ended = true
    notify()
  }
  const onError = (event: { error?: Error }) => {
    failure = event.error ?? new Error('Socket error')
    notify()
  }

  socket.binaryType = 'arraybuffer'
  socket.addEventListener('message', onMessage as any)
  socket.addEventListener('close', onClose)
  socket.addEventListener('error', onError as any)

  stream.source = (async function* (): AsyncGenerator<Uint8Array> {
    try {
      while (true) {
        const next = queue.shift()
        if (next != null) {
          yield next
          continue
        }
        if (failure != null) throw failure
        if (ended) return
        await new Promise<void>(resolve => {
          wake = resolve
        })
      }
    } finally {
      socket.removeEventListener('message', onMessage as any)
      socket.removeEventListener('close', onClose)
      socket.removeEventListener('error', onError as any)
    }
  })()
}
