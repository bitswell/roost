/**
 * Test helpers: a throwaway P-256 key that signs statements the way Nido's message-signing page
 * does, so the checks can be exercised end to end without a real passkey.
 */

import { webcrypto } from 'crypto'
import { bytesToBase64Url, bytesToHex, nidoMessageChallenge } from './assertion'

// Jest's sandboxed globals lack Web Crypto; browsers, Electron and Node itself have it.
if (globalThis.crypto?.subtle == null) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
}

export interface FakePasskey {
  publicKey: Uint8Array
  /** Sign `message` as the account's Nido page would. Overrides let a test break one part. */
  signMessage: (
    message: string,
    account: string,
    overrides?: { origin?: string; rpId?: string; flags?: number; challenge?: string; type?: string }
  ) => Promise<string>
}

export async function createFakePasskey(walletHost = 'nido.fyi'): Promise<FakePasskey> {
  const subtle = globalThis.crypto.subtle
  const pair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const publicKey = new Uint8Array(await subtle.exportKey('raw', pair.publicKey))

  return {
    publicKey,
    signMessage: async (message, account, overrides = {}) => {
      const origin = overrides.origin ?? `https://${account.toLowerCase()}.${walletHost}`
      const rpId = overrides.rpId ?? new URL(origin).hostname
      const challenge = overrides.challenge ?? bytesToBase64Url(await nidoMessageChallenge(message))
      const clientData = new TextEncoder().encode(
        JSON.stringify({ type: overrides.type ?? 'webauthn.get', challenge, origin, crossOrigin: false })
      )
      const rpIdHash = new Uint8Array(await subtle.digest('SHA-256', new TextEncoder().encode(rpId)))
      const authenticatorData = new Uint8Array(37)
      authenticatorData.set(rpIdHash, 0)
      authenticatorData[32] = overrides.flags ?? 0x05
      const clientDataHash = new Uint8Array(await subtle.digest('SHA-256', clientData))
      const signed = new Uint8Array(authenticatorData.length + clientDataHash.length)
      signed.set(authenticatorData, 0)
      signed.set(clientDataHash, authenticatorData.length)
      const signature = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, signed))
      const envelope = {
        type: 'nido-webauthn-assertion',
        publicKey: bytesToHex(publicKey),
        authenticatorData: bytesToHex(authenticatorData),
        clientData: bytesToHex(clientData),
        signature: bytesToHex(signature),
      }
      return bytesToBase64Url(new TextEncoder().encode(JSON.stringify(envelope)))
    },
  }
}
