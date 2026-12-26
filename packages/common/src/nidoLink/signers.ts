/**
 * Which keys currently speak for a Nido account, read from its on-chain configuration.
 *
 * A Nido account is a Perch smart account. Its `configuration()` view returns every installed
 * rule. Decoded from Soroban values to plain data (stellar-base's `scValToNative`), a rule looks
 * like:
 *
 *     { id: 0, name: 'admin', recovery: false, context_type: ['Default'], valid_until: null,
 *       signers: [['External', '<verifier C…>', <65-byte P-256 key>], ['Delegated', 'G…']], ... }
 *
 * A key counts as a current signer of the account when it is an `External` signer of a rule that
 * governs the account as a whole: not the recovery rule, scoped to any contract (`Default`) or
 * to the account itself, and not past its `valid_until` ledger. A key that only authorizes calls
 * to some other contract (a session key for one app, say) does not count.
 */

export interface NidoAccountSigner {
  ruleId: number
  ruleName: string
  /** The verifier contract that checks this signer's signatures. */
  verifier: string
  /** The signer's key, lowercase hex. */
  publicKeyHex: string
}

function toHex(value: unknown): string | null {
  if (value instanceof Uint8Array) return Array.from(value, b => b.toString(16).padStart(2, '0')).join('')
  return null
}

function governsAccount(contextType: unknown, account: string): boolean {
  if (!Array.isArray(contextType)) return false
  if (contextType[0] === 'Default') return true
  return contextType[0] === 'CallContract' && contextType[1] === account
}

function stillValid(validUntil: unknown, latestLedger: number): boolean {
  if (validUntil == null) return true
  const until = typeof validUntil === 'bigint' ? Number(validUntil) : validUntil
  return typeof until === 'number' && until > latestLedger
}

/**
 * The account's current signers, from its decoded `configuration()` and the latest ledger
 * sequence. Throws if the configuration does not have the expected shape.
 */
export function nidoAccountSigners(configuration: unknown, account: string, latestLedger: number): NidoAccountSigner[] {
  const rules = (configuration as { rules?: unknown } | null)?.rules
  if (!Array.isArray(rules)) throw new Error('The account configuration has no rules')
  const out: NidoAccountSigner[] = []
  for (const rule of rules) {
    if (rule == null || typeof rule !== 'object') continue
    const r = rule as Record<string, unknown>
    if (r.recovery !== false) continue
    if (!governsAccount(r.context_type, account)) continue
    if (!stillValid(r.valid_until, latestLedger)) continue
    if (!Array.isArray(r.signers)) continue
    for (const signer of r.signers) {
      if (!Array.isArray(signer) || signer[0] !== 'External' || typeof signer[1] !== 'string') continue
      const publicKeyHex = toHex(signer[2])
      if (!publicKeyHex) continue
      out.push({ ruleId: Number(r.id), ruleName: String(r.name ?? ''), verifier: signer[1], publicKeyHex })
    }
  }
  return out
}
