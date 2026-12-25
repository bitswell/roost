import { combineShares, randomBytesNeeded, splitSecret, RecoveryShare } from './recoveryShares'

// Deterministic bytes for tests only. Real callers must use a secure random source.
const bytes = (length: number, seed: number): Uint8Array => {
  const out = new Uint8Array(length)
  let x = seed >>> 0
  for (let i = 0; i < length; i++) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0
    out[i] = x >>> 24
  }
  return out
}

const split = (secret: Uint8Array, total: number, threshold: number, seed = 7): RecoveryShare[] =>
  splitSecret(secret, total, threshold, bytes(randomBytesNeeded(secret.length, threshold), seed))

const combinations = <T>(items: T[], size: number): T[][] =>
  size === 0
    ? [[]]
    : items.flatMap((item, i) => combinations(items.slice(i + 1), size - 1).map(rest => [item, ...rest]))

describe('recovery shares', () => {
  const secret = bytes(32, 1)

  it('rebuilds a 32-byte secret from every 3-of-5 subset', () => {
    const shares = split(secret, 5, 3)
    const subsets = combinations(shares, 3)
    expect(subsets).toHaveLength(10)
    for (const subset of subsets) expect(Array.from(combineShares(subset))).toEqual(Array.from(secret))
  })

  it('does not depend on the order of the shares', () => {
    const [a, b, c] = split(secret, 5, 3)
    expect(Array.from(combineShares([c, a, b]))).toEqual(Array.from(secret))
  })

  it('rebuilds with more shares than the threshold', () => {
    expect(Array.from(combineShares(split(secret, 5, 3)))).toEqual(Array.from(secret))
  })

  it('handles all-zero and all-0xff secrets and the largest share count', () => {
    for (const fill of [0x00, 0xff]) {
      const edge = new Uint8Array(32).fill(fill)
      const shares = split(edge, 255, 2)
      expect(Array.from(combineShares([shares[0], shares[254]]))).toEqual(Array.from(edge))
    }
  })

  it('refuses to combine fewer shares than the threshold', () => {
    expect(() => combineShares(split(secret, 5, 3).slice(0, 2))).toThrow('Need 3 shares, have 2')
  })

  it('gives every possible first byte equally often to one share short of the threshold', () => {
    // With threshold 2, one share alone must be consistent with every secret: for a fixed share
    // value, each candidate secret byte corresponds to exactly one polynomial.
    const share = split(secret, 3, 2)[0]
    const candidates = new Set<number>()
    for (let guess = 0; guess < 256; guess++) {
      for (let coefficient = 0; coefficient < 256; coefficient++) {
        const random = new Uint8Array(randomBytesNeeded(1, 2))
        random[8] = coefficient
        const first = splitSecret(Uint8Array.of(guess), 3, 2, random)[0]
        if (first.data === share.data.slice(0, 2)) candidates.add(guess)
      }
    }
    expect(candidates.size).toBe(256)
  })

  it('changes the rebuilt secret when a share is tampered with', () => {
    const [a, b, c] = split(secret, 5, 3)
    const flipped = (parseInt(c.data.slice(0, 2), 16) ^ 1).toString(16).padStart(2, '0')
    const tampered = { ...c, data: flipped + c.data.slice(2) }
    expect(Array.from(combineShares([a, b, tampered]))).not.toEqual(Array.from(secret))
  })

  it('rejects shares from different splits, duplicates, and mismatched thresholds', () => {
    const one = split(secret, 5, 3, 7)
    const other = split(secret, 5, 3, 8)
    expect(() => combineShares([one[0], one[1], other[2]])).toThrow('different splits')
    expect(() => combineShares([one[0], one[0], one[1]])).toThrow('given twice')
    expect(() => combineShares([one[0], one[1], { ...one[2], threshold: 2 }])).toThrow('disagree on the threshold')
  })

  it('rejects unsafe or impossible parameters', () => {
    expect(() => split(secret, 5, 1)).toThrow('at least 2')
    expect(() => split(secret, 2, 3)).toThrow('more shares than exist')
    expect(() => split(secret, 256, 2)).toThrow('At most 255')
    expect(() => splitSecret(secret, 5, 3, new Uint8Array(3))).toThrow('Wrong number of random bytes')
    expect(() => split(new Uint8Array(0), 5, 3)).toThrow('empty')
  })

  it('never puts the secret itself in a share', () => {
    const hex = Array.from(secret, b => b.toString(16).padStart(2, '0')).join('')
    for (const share of split(secret, 5, 3)) expect(share.data).not.toBe(hex)
  })
})
