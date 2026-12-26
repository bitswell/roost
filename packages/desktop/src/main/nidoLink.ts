/**
 * Roost: the desktop side of linking a Nido account (docs/roost/DESIGN-NOTES.md, section 2).
 *
 * Signing: Nido's per-account `/sign/?kind=message` page runs in the member's browser, where their
 * passkey lives, and sends its result back by redirecting to a return URL on the requesting app's
 * origin. Nido accepts plain http only on loopback, so the desktop app listens on 127.0.0.1 on a
 * random port for the length of one ceremony, the same way native apps receive OAuth redirects.
 * The return path carries a random nonce, so nothing else on the machine can guess where to post.
 *
 * Verification: reading an account's signers from Stellar testnet happens here rather than in the
 * renderer, so the page's content security policy stays as it is.
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'http'
import { randomBytes } from 'crypto'
import { type AddressInfo } from 'net'
import { ipcMain, shell } from 'electron'
import {
  NIDO_TESTNET_BASE,
  nidoSignMessageUrl,
  parseNidoSignReturn,
  readNidoAccountSigners,
  type NidoAccountSigner,
  type NidoSignReturn,
} from '@quiet/common'
import {
  NIDO_LINK_CANCEL_SIGN,
  NIDO_LINK_READ_SIGNERS,
  NIDO_LINK_SIGN,
  type NidoLinkSignRequest,
} from '../shared/nidoLink'

/** How long to wait for the member to finish in the browser. */
export const NIDO_SIGN_TIMEOUT_MS = 10 * 60 * 1000

const RETURN_PAGE = (heading: string, body: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Roost</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;color:#222}
@media (prefers-color-scheme: dark){body{background:#1e1e1e;color:#eee}}</style></head>
<body><h1>${heading}</h1><p>${body}</p></body></html>`

export interface NidoSignSession {
  /** The URL opened in the browser. */
  url: string
  result: Promise<NidoSignReturn>
  cancel: () => void
}

export interface StartNidoSignOptions {
  account: string
  message: string
  base?: string
  openExternal: (url: string) => Promise<void>
  timeoutMs?: number
}

/**
 * Open Nido's signing page for `message` and wait for it to come back. Resolves with the result,
 * including cancellation and timeout; rejects only if the page could not be opened.
 */
export async function startNidoSignSession(options: StartNidoSignOptions): Promise<NidoSignSession> {
  const nonce = randomBytes(16).toString('hex')
  const returnPath = `/nido-return/${nonce}`
  let settle!: (value: NidoSignReturn) => void
  const result = new Promise<NidoSignReturn>(resolve => {
    settle = resolve
  })
  let done = false

  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (req.method !== 'GET' || url.pathname !== returnPath || done) {
      res.writeHead(404, { 'Content-Type': 'text/plain', Connection: 'close' }).end('Not found')
      return
    }
    const parsed = parseNidoSignReturn(url.search)
    if (parsed == null) {
      res.writeHead(400, { 'Content-Type': 'text/plain', Connection: 'close' }).end('No result')
      return
    }
    const page =
      parsed.status === 'signed'
        ? RETURN_PAGE('Signed', 'Roost has the signature. You can close this tab and go back to Roost.')
        : RETURN_PAGE('Not signed', 'Nothing was signed. You can close this tab and go back to Roost.')
    res
      .writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        Connection: 'close',
      })
      .end(page)
    finish(parsed)
  })

  const finish = (value: NidoSignReturn) => {
    if (done) return
    done = true
    clearTimeout(timer)
    server.close()
    server.closeIdleConnections?.()
    settle(value)
  }
  const timer = setTimeout(
    () => finish({ status: 'error', error: 'Nido did not answer in time' }),
    options.timeoutMs ?? NIDO_SIGN_TIMEOUT_MS
  )

  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => resolve())
    })
  } catch (e) {
    finish({ status: 'error', error: 'Could not listen for Nido' })
    throw e
  }
  const { port } = server.address() as AddressInfo
  const origin = `http://127.0.0.1:${port}`
  let url: string
  try {
    url = nidoSignMessageUrl({
      base: options.base ?? NIDO_TESTNET_BASE,
      account: options.account,
      message: options.message,
      dappOrigin: origin,
      returnUrl: `${origin}${returnPath}`,
    })
    await options.openExternal(url)
  } catch (e) {
    finish({ status: 'error', error: e instanceof Error ? e.message : String(e) })
    throw e
  }
  return { url, result, cancel: () => finish({ status: 'cancelled' }) }
}

let current: NidoSignSession | null = null

export const registerNidoLinkHandlers = (): void => {
  ipcMain.handle(NIDO_LINK_SIGN, async (_event, request: NidoLinkSignRequest): Promise<NidoSignReturn> => {
    if (typeof request?.account !== 'string' || typeof request?.message !== 'string') {
      throw new TypeError('A Nido sign request needs an account and a message')
    }
    current?.cancel()
    const session = await startNidoSignSession({
      account: request.account,
      message: request.message,
      openExternal: url => shell.openExternal(url),
    })
    current = session
    try {
      return await session.result
    } finally {
      if (current === session) current = null
    }
  })
  ipcMain.handle(NIDO_LINK_CANCEL_SIGN, () => {
    current?.cancel()
  })
  ipcMain.handle(NIDO_LINK_READ_SIGNERS, (_event, account: unknown): Promise<NidoAccountSigner[] | null> => {
    if (typeof account !== 'string') throw new TypeError('The account must be a string')
    return readNidoAccountSigners(account)
  })
}
