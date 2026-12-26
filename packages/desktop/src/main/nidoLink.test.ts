/**
 * @jest-environment node
 */
import { request } from 'http'
import { ipcMain } from 'electron'
import { startNidoSignSession, registerNidoLinkHandlers } from './nidoLink'
import { NIDO_LINK_CANCEL_SIGN, NIDO_LINK_READ_SIGNERS, NIDO_LINK_SIGN } from '../shared/nidoLink'

jest.mock('electron', () => ({
  ipcMain: { handle: jest.fn() },
  shell: { openExternal: jest.fn() },
}))

const ACCOUNT = 'CA5XA53MUPHG44ABIGU5F6RG6Y3RCWYO4H6WZHXKMRM7ZL7IGF6LIXCY'

function get(url: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    request(url, { agent: false }, res => {
      let body = ''
      res.on('data', chunk => (body += chunk))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
    })
      .on('error', reject)
      .end()
  })
}

/** Start a session and capture the Nido URL it opens. */
async function start(timeoutMs?: number) {
  let opened = ''
  const session = await startNidoSignSession({
    account: ACCOUNT,
    message: 'hello',
    timeoutMs,
    openExternal: async url => {
      opened = url
    },
  })
  const nido = new URL(opened)
  return { session, nido, returnUrl: nido.searchParams.get('return')! }
}

describe('startNidoSignSession', () => {
  it("opens the account's Nido signing page with a loopback return URL", async () => {
    const { session, nido, returnUrl } = await start()
    expect(nido.origin).toBe(`https://${ACCOUNT.toLowerCase()}.nido.fyi`)
    expect(nido.pathname).toBe('/sign/')
    expect(nido.searchParams.get('kind')).toBe('message')
    expect(nido.searchParams.get('message')).toBe('hello')
    const dapp = nido.searchParams.get('dapp')!
    expect(dapp).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    expect(returnUrl.startsWith(`${dapp}/nido-return/`)).toBe(true)
    session.cancel()
    expect(await session.result).toEqual({ status: 'cancelled' })
  })

  it('resolves with the signature Nido appends to the return URL', async () => {
    const { session, returnUrl } = await start()
    const res = await get(`${returnUrl}?nido_signed=abc123&kind=message`)
    expect(res.status).toBe(200)
    expect(res.body).toContain('Roost has the signature')
    expect(await session.result).toEqual({ status: 'signed', signedMessage: 'abc123' })
  })

  it('reports cancellation from Nido', async () => {
    const { session, returnUrl } = await start()
    await get(`${returnUrl}?nido_sign=cancelled`)
    expect(await session.result).toEqual({ status: 'cancelled' })
  })

  it('ignores requests to any other path', async () => {
    const { session, returnUrl } = await start()
    const other = new URL(returnUrl)
    other.pathname = '/nido-return/guess'
    expect((await get(`${other.toString()}?nido_signed=forged`)).status).toBe(404)
    expect((await get(returnUrl)).status).toBe(400)
    session.cancel()
    expect(await session.result).toEqual({ status: 'cancelled' })
  })

  it('stops listening once it has an answer', async () => {
    const { session, returnUrl } = await start()
    await get(`${returnUrl}?nido_signed=first`)
    await session.result
    await expect(get(`${returnUrl}?nido_signed=second`)).rejects.toThrow()
  })

  it('gives up after the timeout', async () => {
    const { session } = await start(20)
    expect(await session.result).toEqual({ status: 'error', error: 'Nido did not answer in time' })
  })

  it('rejects when the browser cannot be opened', async () => {
    await expect(
      startNidoSignSession({
        account: ACCOUNT,
        message: 'hello',
        openExternal: async () => {
          throw new Error('no browser')
        },
      })
    ).rejects.toThrow('no browser')
  })

  it('refuses an account that is not a contract address', async () => {
    await expect(
      startNidoSignSession({ account: 'GABC', message: 'hello', openExternal: async () => {} })
    ).rejects.toThrow('Not a Stellar contract address')
  })
})

describe('registerNidoLinkHandlers', () => {
  it('registers the sign, cancel and read-signers channels', () => {
    registerNidoLinkHandlers()
    const channels = (ipcMain.handle as jest.Mock).mock.calls.map(call => call[0])
    expect(channels).toEqual(expect.arrayContaining([NIDO_LINK_SIGN, NIDO_LINK_CANCEL_SIGN, NIDO_LINK_READ_SIGNERS]))
  })
})
