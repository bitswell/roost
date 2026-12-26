/**
 * Checking the signature Nido's `/sign/?kind=message` page returns.
 *
 * A Nido account signs with a passkey, so the "signature" is a WebAuthn assertion. Nido returns it
 * as base64url-encoded JSON (`passkeyAssertEnvelope` in Nido's `packages/frontend/src/lib/walletSign.ts`):
 *
 *     { type: 'nido-webauthn-assertion', publicKey, authenticatorData, clientData, signature }
 *
 * with every value hex: `publicKey` is the 65-byte uncompressed P-256 key, `signature` the 64-byte
 * r‖s form (low-S). The passkey signed `authenticatorData ‖ sha256(clientData)`, and clientData's
 * challenge is `sha256("Nido signed message (v1):\n" ‖ message)` (Nido's `messageSigning.ts`).
 *
 * This module checks all of that and that the ceremony ran on the account's own Nido page. Whether
 * the key is one of the account's signers is a separate, on-chain question (`signers.ts`).
 */

/** Nido's domain prefix for message signing. Must equal `MESSAGE_SIGNING_DOMAIN` in Nido. */
export const NIDO_MESSAGE_SIGNING_DOMAIN = 'Nido signed message (v1):\n'

const ENVELOPE_TYPE = 'nido-webauthn-assertion'
const AUTHENTICATOR_DATA_MIN_LEN = 37
const FLAG_USER_PRESENT = 0x01
const FLAG_USER_VERIFIED = 0x04

export interface NidoAssertion {
  /** 65-byte uncompressed P-256 public key. */
  publicKey: Uint8Array
  authenticatorData: Uint8Array
  clientDataJson: Uint8Array
  /** 64 bytes, r‖s. */
  signature: Uint8Array
}

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle
  if (!s) throw new Error('Web Crypto is not available')
  return s
}

function hexToBytes(hex: unknown, what: string): Uint8Array {
  if (typeof hex !== 'string' || hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) {
    throw new Error(`${what} is not hex`)
  }
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

/** Unpadded base64url, as WebAuthn and Nido use it. Self-contained so it runs on every platform. */
export function base64UrlToBytes(input: string): Uint8Array {
  if (typeof input !== 'string' || !/^[A-Za-z0-9_-]*$/.test(input) || input.length % 4 === 1) {
    throw new Error('not base64url')
  }
  const out: number[] = []
  let buffer = 0
  let bits = 0
  for (const char of input) {
    buffer = (buffer << 6) | B64URL.indexOf(char)
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out.push((buffer >> bits) & 0xff)
    }
  }
  return Uint8Array.from(out)
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let out = ''
  let buffer = 0
  let bits = 0
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte
    bits += 8
    while (bits >= 6) {
      bits -= 6
      out += B64URL[(buffer >> bits) & 0x3f]
    }
    buffer &= (1 << bits) - 1
  }
  if (bits > 0) out += B64URL[(buffer << (6 - bits)) & 0x3f]
  return out
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length)
  out.set(a, 0)
  out.set(b, a.length)
  return out
}

async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await subtle().digest('SHA-256', bytes))
}

/** Decode Nido's returned value. Throws with a short reason when it is malformed. */
export function decodeNidoSignedMessage(signedMessage: string): NidoAssertion {
  let envelope: Record<string, unknown>
  try {
    envelope = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(base64UrlToBytes(signedMessage)))
  } catch {
    throw new Error('The signature is not a Nido assertion')
  }
  if (envelope == null || typeof envelope !== 'object' || envelope.type !== ENVELOPE_TYPE) {
    throw new Error('The signature is not a Nido assertion')
  }
  const assertion: NidoAssertion = {
    publicKey: hexToBytes(envelope.publicKey, 'publicKey'),
    authenticatorData: hexToBytes(envelope.authenticatorData, 'authenticatorData'),
    clientDataJson: hexToBytes(envelope.clientData, 'clientData'),
    signature: hexToBytes(envelope.signature, 'signature'),
  }
  if (assertion.publicKey.length !== 65 || assertion.publicKey[0] !== 0x04) {
    throw new Error('The signing key is not an uncompressed P-256 key')
  }
  if (assertion.signature.length !== 64) throw new Error('The signature is not 64 bytes')
  return assertion
}

/** The 32-byte WebAuthn challenge Nido signs for `message`. */
export async function nidoMessageChallenge(message: string): Promise<Uint8Array> {
  const enc = new TextEncoder()
  return sha256(concat(enc.encode(NIDO_MESSAGE_SIGNING_DOMAIN), enc.encode(message)))
}

export type NidoAssertionCheck = { ok: true } | { ok: false; reason: string }

export interface NidoAssertionExpectation {
  /** The exact message that should have been signed. */
  message: string
  /** The account whose Nido page should have run the ceremony. */
  account: string
  /** Wallet hosts (e.g. `nido.fyi`) whose account pages are accepted. */
  walletHosts: readonly string[]
}

function fail(reason: string): NidoAssertionCheck {
  return { ok: false, reason }
}

/**
 * Check every part of the assertion except whether its key belongs to the account: the client
 * data (type, challenge, origin, not cross-origin), the authenticator data (relying party, user
 * present and verified) and the P-256 signature.
 */
export async function checkNidoAssertion(
  assertion: NidoAssertion,
  expected: NidoAssertionExpectation
): Promise<NidoAssertionCheck> {
  let clientData: { type?: unknown; challenge?: unknown; origin?: unknown; crossOrigin?: unknown }
  try {
    clientData = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(assertion.clientDataJson))
  } catch {
    return fail('The signature carries unreadable client data')
  }
  if (clientData == null || typeof clientData !== 'object') return fail('The signature carries unreadable client data')
  if (clientData.type !== 'webauthn.get') return fail('The signature is not a passkey assertion')

  const challenge = await nidoMessageChallenge(expected.message)
  if (clientData.challenge !== bytesToBase64Url(challenge)) return fail('The signature is for a different message')

  const accountHost = expected.account.toLowerCase()
  const allowedOrigins = expected.walletHosts.map(host => `https://${accountHost}.${host}`)
  if (typeof clientData.origin !== 'string' || !allowedOrigins.includes(clientData.origin)) {
    return fail("The signature was not made on the account's Nido page")
  }
  if (clientData.crossOrigin === true) return fail('The signature was made in a cross-origin frame')

  const authData = assertion.authenticatorData
  if (authData.length < AUTHENTICATOR_DATA_MIN_LEN) return fail('The authenticator data is too short')
  const rpId = new URL(clientData.origin).hostname
  const rpIdHash = await sha256(new TextEncoder().encode(rpId))
  if (!bytesEqual(authData.subarray(0, 32), rpIdHash)) return fail('The passkey belongs to a different site')
  const flags = authData[32]
  if ((flags & FLAG_USER_PRESENT) === 0) return fail('The passkey did not record user presence')
  if ((flags & FLAG_USER_VERIFIED) === 0) return fail('The passkey did not record user verification')

  let valid = false
  try {
    const key = await subtle().importKey('raw', assertion.publicKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, [
      'verify',
    ])
    const signed = concat(authData, await sha256(assertion.clientDataJson))
    valid = await subtle().verify({ name: 'ECDSA', hash: 'SHA-256' }, key, assertion.signature, signed)
  } catch {
    valid = false
  }
  return valid ? { ok: true } : fail('The signature does not match the key')
}
