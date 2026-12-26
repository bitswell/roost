/**
 * The shape check for the `nidoLink` field of a user profile, applied before a profile is stored
 * or accepted from a peer. It only bounds the record; whether the link holds is `evaluateNidoLink`.
 */

import type { NidoLinkProof } from '@quiet/types'

/** Longer than any canonical statement: ids and keys are at most 128 characters each. */
const MAX_STATEMENT_LENGTH = 2048
/** A passkey assertion envelope is about 1 KB; leave room for longer authenticator data. */
const MAX_SIGNED_MESSAGE_LENGTH = 8192

/** Why `value` is not an acceptable `nidoLink` field, or `undefined` when it is. `null` is fine. */
export function nidoLinkFieldProblem(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'object' || Array.isArray(value)) return 'The Nido link is not a record'
  const proof = value as Partial<NidoLinkProof>
  const keys = Object.keys(proof).sort().join(',')
  if (keys !== 'signedMessage,statement,version') return 'The Nido link has unexpected fields'
  if (proof.version !== 1) return 'The Nido link has an unknown version'
  if (typeof proof.statement !== 'string' || proof.statement.length > MAX_STATEMENT_LENGTH) {
    return 'The Nido link statement is malformed'
  }
  if (typeof proof.signedMessage !== 'string' || proof.signedMessage.length > MAX_SIGNED_MESSAGE_LENGTH) {
    return 'The Nido link signature is malformed'
  }
  return undefined
}
