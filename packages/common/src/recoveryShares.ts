/**
 * Splitting a recovery secret into shares (Shamir's secret sharing over GF(2^8)).
 *
 * A Nido recovery kit holds one 32-byte secret. `splitSecret` turns it into `total`
 * shares so that any `threshold` of them rebuild it and any fewer reveal nothing
 * about it. Each share is handed to a different trusted member.
 *
 * This module is pure: the caller supplies the random bytes, so it can be tested
 * with fixed values and used with any secure random source.
 */

export interface RecoveryShare {
  /** Format version. */
  version: 1
  /** How many shares are needed to rebuild the secret. */
  threshold: number
  /** Which share this is, 1..255. Never 0: evaluating at 0 would give the secret. */
  index: number
  /** Share bytes, hex. Same length as the secret. */
  data: string
  /** Identifies the split, so shares from different splits are never mixed. Hex. */
  splitId: string
}

const EXP = new Uint8Array(510)
const LOG = new Uint8Array(256)
;(() => {
  // Powers of the generator 3 in GF(2^8) with the AES polynomial x^8 + x^4 + x^3 + x + 1.
  let x = 1
  for (let i = 0; i < 255; i++) {
    EXP[i] = x
    LOG[x] = i
    x ^= ((x << 1) ^ (x & 0x80 ? 0x11b : 0)) & 0xff
  }
  for (let i = 255; i < 510; i++) EXP[i] = EXP[i - 255]
})()

const mul = (a: number, b: number): number => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]])
const div = (a: number, b: number): number => {
  if (b === 0) throw new Error('Division by zero in GF(256)')
  return a === 0 ? 0 : EXP[LOG[a] + 255 - LOG[b]]
}

const toHex = (bytes: Uint8Array): string => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
const fromHex = (hex: string): Uint8Array => {
  if (!/^([0-9a-f]{2})+$/.test(hex)) throw new Error('Share data is not lowercase hex')
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}

/** Random bytes `splitSecret` needs: 8 for the split id, then (threshold - 1) per secret byte. */
export const randomBytesNeeded = (secretLength: number, threshold: number): number => 8 + secretLength * (threshold - 1)

/**
 * Split `secret` into `total` shares, any `threshold` of which rebuild it.
 * `random` must be `randomBytesNeeded(secret.length, threshold)` bytes from a secure source.
 */
export const splitSecret = (
  secret: Uint8Array,
  total: number,
  threshold: number,
  random: Uint8Array
): RecoveryShare[] => {
  if (secret.length === 0) throw new Error('Secret is empty')
  if (!Number.isInteger(threshold) || !Number.isInteger(total)) throw new Error('Counts must be whole numbers')
  if (threshold < 2) throw new Error('Threshold must be at least 2, or one person alone holds the secret')
  if (total < threshold) throw new Error('Cannot need more shares than exist')
  if (total > 255) throw new Error('At most 255 shares')
  if (random.length !== randomBytesNeeded(secret.length, threshold)) throw new Error('Wrong number of random bytes')

  const splitId = toHex(random.subarray(0, 8))
  const shares = Array.from({ length: total }, () => new Uint8Array(secret.length))
  for (let byte = 0; byte < secret.length; byte++) {
    // A random polynomial of degree threshold - 1 whose constant term is the secret byte.
    const coefficients = random.subarray(8 + byte * (threshold - 1), 8 + (byte + 1) * (threshold - 1))
    for (let s = 0; s < total; s++) {
      const x = s + 1
      // Horner's rule, highest coefficient first.
      let y = 0
      for (let c = coefficients.length - 1; c >= 0; c--) y = mul(y, x) ^ coefficients[c]
      shares[s][byte] = mul(y, x) ^ secret[byte]
    }
  }
  return shares.map((data, s) => ({ version: 1, threshold, index: s + 1, data: toHex(data), splitId }))
}

/** Rebuild the secret from at least `threshold` shares of one split. Throws on a bad set. */
export const combineShares = (shares: RecoveryShare[]): Uint8Array => {
  if (shares.length === 0) throw new Error('No shares given')
  const { threshold, splitId } = shares[0]
  const seen = new Set<number>()
  for (const share of shares) {
    if (share.version !== 1) throw new Error('Unknown share version')
    if (share.splitId !== splitId) throw new Error('Shares come from different splits')
    if (share.threshold !== threshold) throw new Error('Shares disagree on the threshold')
    if (!Number.isInteger(share.index) || share.index < 1 || share.index > 255) throw new Error('Bad share index')
    if (seen.has(share.index)) throw new Error('The same share was given twice')
    seen.add(share.index)
  }
  if (shares.length < threshold) throw new Error(`Need ${threshold} shares, have ${shares.length}`)

  const used = shares.slice(0, threshold)
  const data = used.map(share => fromHex(share.data))
  const length = data[0].length
  if (data.some(d => d.length !== length)) throw new Error('Shares have different lengths')

  const secret = new Uint8Array(length)
  for (let i = 0; i < used.length; i++) {
    // Lagrange basis polynomial for share i, evaluated at 0. In GF(2^8), subtraction is XOR.
    let basis = 1
    for (let j = 0; j < used.length; j++) {
      if (i === j) continue
      basis = mul(basis, div(used[j].index, used[i].index ^ used[j].index))
    }
    for (let byte = 0; byte < length; byte++) secret[byte] ^= mul(data[i][byte], basis)
  }
  return secret
}
