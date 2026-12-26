/**
 * Roost: renderer side of linking a Nido account. Signing and testnet reads run in the main
 * process (main/nidoLink.ts); this file asks for them and caches what profiles show.
 */

import { ipcRenderer } from 'electron'
import {
  evaluateNidoLink,
  type NidoAccountSigner,
  type NidoLinkExpectation,
  type NidoLinkStatus,
  type NidoSignerReader,
  type NidoSignReturn,
} from '@quiet/common'
import type { NidoLinkProof } from '@quiet/types'
import { NIDO_LINK_CANCEL_SIGN, NIDO_LINK_READ_SIGNERS, NIDO_LINK_SIGN } from '../shared/nidoLink'

export const signWithNido = (account: string, message: string): Promise<NidoSignReturn> =>
  ipcRenderer.invoke(NIDO_LINK_SIGN, { account, message })

export const cancelNidoSign = (): Promise<void> => ipcRenderer.invoke(NIDO_LINK_CANCEL_SIGN)

const readSignersOverIpc: NidoSignerReader = account =>
  ipcRenderer.invoke(NIDO_LINK_READ_SIGNERS, account) as Promise<NidoAccountSigner[] | null>

/** How long a result is reused before testnet is asked again. */
const CACHE_MS = 5 * 60 * 1000
/** An "unchecked" result (testnet unreachable) is retried sooner. */
const RETRY_MS = 30 * 1000

const cache = new Map<string, { at: number; status: Promise<NidoLinkStatus> }>()

function cacheKey(proof: NidoLinkProof, expected: NidoLinkExpectation): string {
  return JSON.stringify([proof.statement, proof.signedMessage, expected.member, expected.community, expected.memberKey])
}

/**
 * The status to show for a profile's Nido link. Results are cached per link for a few minutes,
 * and never past the link's expiry.
 */
export function checkNidoLink(
  proof: NidoLinkProof,
  expected: NidoLinkExpectation,
  readSigners: NidoSignerReader = readSignersOverIpc,
  now: () => Date = () => new Date()
): Promise<NidoLinkStatus> {
  const key = cacheKey(proof, expected)
  const hit = cache.get(key)
  if (hit && now().getTime() - hit.at < CACHE_MS) return hit.status
  const at = now().getTime()
  const status = evaluateNidoLink(proof, expected, { now: now(), readSigners })
  cache.set(key, { at, status })
  void status.then(s => {
    const entry = cache.get(key)
    if (entry?.status !== status) return
    if (s.state === 'unchecked') entry.at = at - CACHE_MS + RETRY_MS
    else if (s.state === 'verified' && s.expiresAt) entry.at = Math.min(at, s.expiresAt.getTime() - CACHE_MS)
  })
  return status
}

/** Forget cached results, e.g. after the member changes their own link. */
export function clearNidoLinkCache(): void {
  cache.clear()
}
