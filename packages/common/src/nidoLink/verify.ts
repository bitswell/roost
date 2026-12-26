/**
 * Deciding what a member's profile should say about their Nido link.
 *
 * - verified: the statement names this member, their current Roost key and this community; the
 *   account's Nido page signed it with a passkey; that passkey is one of the account's signers on
 *   testnet right now; and it has not expired.
 * - expired: all of the above held when it was made, but the expiry has passed.
 * - no-longer-valid: the signature is genuine but something changed since: the passkey is no
 *   longer a signer of the account, the account is gone, or the member's Roost key changed.
 * - invalid: the link does not check out at all (wrong member or community, bad signature).
 * - unchecked: it could not be checked right now (testnet unreachable, member key unknown).
 */

import type { NidoLinkProof } from '@quiet/types'
import { checkNidoAssertion, decodeNidoSignedMessage, bytesToHex } from './assertion'
import { parseNidoLinkStatement } from './statement'
import { NIDO_TESTNET_WALLET_HOSTS } from './urls'
import type { NidoAccountSigner } from './signers'

export type NidoLinkState = 'verified' | 'expired' | 'no-longer-valid' | 'invalid' | 'unchecked'

export interface NidoLinkStatus {
  state: NidoLinkState
  /** Why, in a sentence, for anything other than verified. */
  reason?: string
  /** The linked account, once the statement has parsed. */
  account?: string
  expiresAt?: Date
}

export interface NidoLinkExpectation {
  /** The user id whose profile carries the link. */
  member: string
  /** The community's team id. */
  community: string
  /** The member's current public signing key, if known. */
  memberKey?: string
}

/** Reads an account's current signers. `null` when the account does not exist on the network. */
export type NidoSignerReader = (account: string) => Promise<NidoAccountSigner[] | null>

export interface EvaluateNidoLinkOptions {
  now: Date
  readSigners: NidoSignerReader
  /** Wallet hosts whose account pages are accepted. Defaults to the testnet deployments. */
  walletHosts?: readonly string[]
}

/** How far ahead of this device's clock an issue time may be. */
const CLOCK_SKEW_MS = 10 * 60 * 1000

/** Check a profile's Nido link. Never throws. */
export async function evaluateNidoLink(
  proof: NidoLinkProof,
  expected: NidoLinkExpectation,
  options: EvaluateNidoLinkOptions
): Promise<NidoLinkStatus> {
  if (proof == null || proof.version !== 1 || typeof proof.statement !== 'string') {
    return { state: 'invalid', reason: 'The link is in a format this version of Roost does not read' }
  }
  const parsed = parseNidoLinkStatement(proof.statement)
  if (parsed.ok === false) return { state: 'invalid', reason: parsed.error }
  const statement = parsed.statement
  const base = { account: statement.account, expiresAt: statement.expiresAt }

  if (statement.member !== expected.member) {
    return { ...base, state: 'invalid', reason: 'The link was made for a different member' }
  }
  if (statement.community !== expected.community) {
    return { ...base, state: 'invalid', reason: 'The link was made for a different community' }
  }

  let assertion
  try {
    assertion = decodeNidoSignedMessage(proof.signedMessage)
  } catch (e) {
    return { ...base, state: 'invalid', reason: e instanceof Error ? e.message : String(e) }
  }
  const check = await checkNidoAssertion(assertion, {
    message: proof.statement,
    account: statement.account,
    walletHosts: options.walletHosts ?? NIDO_TESTNET_WALLET_HOSTS,
  })
  if (check.ok === false) return { ...base, state: 'invalid', reason: check.reason }

  const now = options.now.getTime()
  if (statement.issuedAt.getTime() > now + CLOCK_SKEW_MS) {
    return { ...base, state: 'invalid', reason: 'The link claims to have been made in the future' }
  }
  if (now >= statement.expiresAt.getTime()) {
    return { ...base, state: 'expired', reason: 'The link has expired. The member can link the account again.' }
  }

  if (expected.memberKey == null) {
    return { ...base, state: 'unchecked', reason: "The member's Roost key is not known yet" }
  }
  if (statement.memberKey !== expected.memberKey) {
    return { ...base, state: 'no-longer-valid', reason: "The member's Roost key has changed since the link was made" }
  }

  let signers: NidoAccountSigner[] | null
  try {
    signers = await options.readSigners(statement.account)
  } catch {
    return { ...base, state: 'unchecked', reason: 'Could not reach Stellar testnet to check the account' }
  }
  if (signers == null) {
    return { ...base, state: 'no-longer-valid', reason: 'The account no longer exists on testnet' }
  }
  const signingKey = bytesToHex(assertion.publicKey)
  if (!signers.some(s => s.publicKeyHex === signingKey)) {
    return { ...base, state: 'no-longer-valid', reason: 'The passkey that signed is no longer a signer of the account' }
  }
  return { ...base, state: 'verified' }
}
