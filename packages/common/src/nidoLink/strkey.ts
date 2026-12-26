/**
 * Just enough of Stellar's StrKey format to tell whether a string is a contract address (C…).
 *
 * A StrKey is base32 (RFC 4648, no padding) over: one version byte, the 32-byte payload, and a
 * two-byte little-endian CRC16-XModem checksum of the first 33 bytes. Contract addresses use
 * version byte 2 << 3, which is why they all start with "C".
 */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const CONTRACT_VERSION_BYTE = 2 << 3
const DECODED_LENGTH = 35
const ENCODED_LENGTH = 56

function base32Decode(input: string): Uint8Array | null {
  const out: number[] = []
  let buffer = 0
  let bits = 0
  for (const char of input) {
    const value = ALPHABET.indexOf(char)
    if (value < 0) return null
    buffer = (buffer << 5) | value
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

/** True when `address` is a well-formed Stellar contract address (C…, 56 characters). */
export function isContractAddress(address: string): boolean {
  if (typeof address !== 'string' || address.length !== ENCODED_LENGTH || address[0] !== 'C') return false
  const bytes = base32Decode(address)
  if (!bytes || bytes.length !== DECODED_LENGTH || bytes[0] !== CONTRACT_VERSION_BYTE) return false
  const expected = crc16Xmodem(bytes.subarray(0, 33))
  const actual = bytes[33] | (bytes[34] << 8)
  return expected === actual
}
