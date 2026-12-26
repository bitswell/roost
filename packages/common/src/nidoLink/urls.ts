/**
 * URLs for Nido's per-account signing page.
 *
 * These follow `accountOrigin` and `signMessageUrl` in Nido's
 * `packages/stellar-wallets-kit-module/src/urls.ts` (https://github.com/nidohq/nido). Roost does
 * not depend on that package, so the two functions are restated here; the tests pin the same
 * outputs Nido's own tests do.
 */

import { isContractAddress } from './strkey'

/** The hosted Nido wallet that runs on Stellar testnet. */
export const NIDO_TESTNET_BASE = 'https://nido.fyi'

/** Nido deployments whose account pages Roost accepts signatures from. Both run on testnet. */
export const NIDO_TESTNET_WALLET_HOSTS: readonly string[] = ['nido.fyi', 'test.nido.fyi']

function splitScheme(base: string): [string | null, string] {
  const m = base.match(/^([a-z]+):\/\/(.+)$/i)
  if (m) return [m[1], m[2]]
  return [null, base]
}

/** A PR-preview base (`<N>.<apex>`) as `["<N>", apex]`, otherwise `[null, host]`. */
function splitPreview(host: string): [string | null, string] {
  const parts = host.split('.')
  if (parts.length <= 1) return [null, host]
  const numeric = parts[0].match(/^(\d+)$/)
  if (numeric) return [numeric[1], parts.slice(1).join('.')]
  const legacy = parts[0].match(/^pr-(\d+)$/)
  if (legacy) return [legacy[1], parts.slice(1).join('.')]
  return [null, host]
}

/** The wallet origin for one smart account: its lowercased address as a subdomain of `base`. */
export function nidoAccountOrigin(base: string, account: string): string {
  if (!isContractAddress(account)) {
    throw new Error(`Not a Stellar contract address: ${account}`)
  }
  const [scheme, host] = splitScheme(base)
  const acc = account.toLowerCase()
  const [preview, apex] = splitPreview(host)
  const accountHost = preview ? `${acc}--${preview}.${apex}` : `${acc}.${host}`
  return `${scheme ?? 'https'}://${accountHost}`
}

export interface NidoSignMessageUrlParams {
  /** Nido base domain, optionally with a scheme. */
  base: string
  /** The smart account (C…) that should sign. */
  account: string
  /** The exact text to sign. */
  message: string
  /** The origin Nido shows as the requester. `return` must share it. */
  dappOrigin: string
  /** Where Nido sends the browser back to, with `nido_signed` (or `nido_sign`) in the query. */
  returnUrl: string
}

/** The per-account message-signing page, `<account>.<base>/sign/?kind=message`. */
export function nidoSignMessageUrl(p: NidoSignMessageUrlParams): string {
  const u = new URL('/sign/', nidoAccountOrigin(p.base, p.account))
  u.searchParams.set('kind', 'message')
  u.searchParams.set('message', p.message)
  u.searchParams.set('dapp', p.dappOrigin)
  u.searchParams.set('return', p.returnUrl)
  return u.toString()
}

export type NidoSignReturn =
  | { status: 'signed'; signedMessage: string }
  | { status: 'cancelled' }
  | { status: 'error'; error: string }

/**
 * Read the result Nido appended to the return URL. Mirrors `parseSignReturn` in Nido's
 * `handover.ts`, restricted to message signing. `null` when the query carries no result.
 */
export function parseNidoSignReturn(search: string): NidoSignReturn | null {
  const p = new URLSearchParams(search)
  const signed = p.get('nido_signed')
  if (signed) {
    const kind = p.get('kind')
    if (kind != null && kind !== 'message') return { status: 'error', error: `Nido returned a ${kind} signature` }
    return { status: 'signed', signedMessage: signed }
  }
  const sign = p.get('nido_sign')
  if (sign === 'cancelled') return { status: 'cancelled' }
  if (sign === 'error') return { status: 'error', error: p.get('nido_error') ?? 'Nido could not sign' }
  if (sign === 'switch-account') return { status: 'error', error: 'A different account was chosen in Nido' }
  return null
}
