/**
 * Just enough of Stellar's StrKey format for account (G…) and contract (C…) addresses.
 *
 * A StrKey is base32 (RFC 4648, no padding) over: one version byte, the 32-byte payload, and a
 * two-byte little-endian CRC16-XModem checksum of the first 33 bytes. Accounts use version byte
 * 6 << 3 and contracts 2 << 3, which is why they start with "G" and "C".
 */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const DECODED_LENGTH = 35
const ENCODED_LENGTH = 56

export const STRKEY_VERSION = { account: 6 << 3, contract: 2 << 3 } as const

function base32Decode(input: string): Uint8Array | null {
  const out: number[] = []
  let buffer = 0
  let bits = 0
  for (const char of input) {
    const value = ALPHABET.indexOf(char)
    if (value < 0) return null
    buffer = ((buffer << 5) | value) & 0xffff
    bits += 5
    if (bits >= 8) {
      bits -= 8
      out.push((buffer >> bits) & 0xff)
    }
  }
  // Leftover bits must be zero padding, or two strings would decode to the same bytes.
  if (bits > 0 && (buffer & ((1 << bits) - 1)) !== 0) return null
  return Uint8Array.from(out)
}

function base32Encode(bytes: Uint8Array): string {
  let out = ''
  let buffer = 0
  let bits = 0
  for (const byte of bytes) {
    buffer = ((buffer << 8) | byte) & 0xffff
    bits += 8
    while (bits >= 5) {
      bits -= 5
      out += ALPHABET[(buffer >> bits) & 0x1f]
    }
  }
  if (bits > 0) out += ALPHABET[(buffer << (5 - bits)) & 0x1f]
  return out
}

function crc16Xmodem(bytes: Uint8Array): number {
  let crc = 0
  for (const byte of bytes) {
    crc ^= byte << 8
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
    }
  }
  return crc
}

/** Encode a 32-byte payload under `version` as a StrKey. */
export function encodeStrKey(version: number, payload: Uint8Array): string {
  if (payload.length !== 32) throw new Error('A StrKey payload is 32 bytes')
  const body = new Uint8Array(DECODED_LENGTH)
  body[0] = version
  body.set(payload, 1)
  const crc = crc16Xmodem(body.subarray(0, 33))
  body[33] = crc & 0xff
  body[34] = crc >> 8
  return base32Encode(body)
}

/** The 32-byte payload of a StrKey with `version`, or `null` if `address` is not one. */
function decodeStrKey(version: number, address: string): Uint8Array | null {
  if (typeof address !== 'string' || address.length !== ENCODED_LENGTH) return null
  const bytes = base32Decode(address)
  if (!bytes || bytes.length !== DECODED_LENGTH || bytes[0] !== version) return null
  const expected = crc16Xmodem(bytes.subarray(0, 33))
  if (expected !== (bytes[33] | (bytes[34] << 8))) return null
  return bytes.slice(1, 33)
}

/** The 32-byte contract id of a contract address (C…), or `null` if it is not one. */
export function contractAddressBytes(address: string): Uint8Array | null {
  return decodeStrKey(STRKEY_VERSION.contract, address)
}

/** True when `address` is a well-formed Stellar contract address (C…, 56 characters). */
export function isContractAddress(address: string): boolean {
  return contractAddressBytes(address) !== null
}
