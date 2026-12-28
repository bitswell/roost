import { jest } from '@jest/globals'
import type { AddressInfo } from 'net'
import { WebSocketServer } from 'ws'
import { connect } from 'it-ws/client'
import { listenFromCreation } from './early-messages'

jest.setTimeout(20000)

const sleep = async (ms: number) => await new Promise(resolve => setTimeout(resolve, ms))

const firstChunk = async (source: AsyncIterable<Uint8Array>, withinMs: number): Promise<Uint8Array | 'nothing'> => {
  const iterator = source[Symbol.asyncIterator]()
  return await Promise.race([
    iterator.next().then(result => (result.done === true ? 'nothing' : result.value)),
    sleep(withinMs).then(() => 'nothing' as const),
  ])
}

// The remote end of a libp2p connection sends its connection-protector nonce as soon as it accepts.
// A dial reads only after several async steps, so the frame has to survive until then.
describe('listenFromCreation', () => {
  let server: WebSocketServer
  let url: string

  beforeEach(async () => {
    server = new WebSocketServer({ port: 0 })
    await new Promise(resolve => server.once('listening', resolve))
    url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`
    server.on('connection', socket => {
      socket.send(Uint8Array.from([1, 2, 3]))
    })
  })

  afterEach(async () => {
    for (const client of server.clients) client.terminate()
    await new Promise(resolve => server.close(resolve))
  })

  it('it-ws alone drops a frame that arrives before the first read', async () => {
    const stream = connect(url)
    await stream.connected()
    await sleep(200)

    expect(await firstChunk(stream.source, 500)).toBe('nothing')
    await stream.close()
  })

  it('keeps a frame that arrives before the first read', async () => {
    const stream = connect(url)
    listenFromCreation(stream)
    await stream.connected()
    await sleep(200)

    expect(await firstChunk(stream.source, 500)).toEqual(Uint8Array.from([1, 2, 3]))
    await stream.close()
  })

  it('delivers later frames in order and ends when the socket closes', async () => {
    server.removeAllListeners('connection')
    server.on('connection', socket => {
      socket.send(Uint8Array.from([1]))
      setTimeout(() => socket.send(Uint8Array.from([2])), 50)
      setTimeout(() => socket.close(), 150)
    })
    const stream = connect(url)
    listenFromCreation(stream)
    await stream.connected()

    const received: number[] = []
    for await (const chunk of stream.source) received.push(...chunk)

    expect(received).toEqual([1, 2])
  })
})
