/**
 * The statement a Nido account signs to link itself to a Roost member.
 *
 * Canonical encoding (version 1). UTF-8 text, lines separated by a single LF, no trailing
 * newline, exactly these nine lines in this order:
 *
 *     Roost account link (v1)
 *     Links a Roost community member to this Nido account. Community members check it against the account's current signers.
 *     network: testnet
 *     account: <Nido smart account, C…>
 *     community: <Roost community (team) id>
 *     member: <Roost member (user) id>
 *     member-key: <the member's public signing key on the community's sigchain>
 *     issued: <YYYY-MM-DDTHH:MM:SSZ>
 *     expires: <YYYY-MM-DDTHH:MM:SSZ>
 *
 * The first line is the domain-separation prefix: it marks the text as a Roost link statement
 * and carries the version, so a message the same account signs for any other purpose can never
 * parse as one. Nido adds its own prefix ("Nido signed message (v1):\n") before hashing, which
 * keeps every message apart from transaction signatures.
 *
 * Parsing is strict: a statement is accepted only if re-encoding the parsed fields gives back
 * the exact same text, so each set of fields has one encoding and one signature covers it.
 */

export const NIDO_LINK_STATEMENT_HEADER = 'Roost account link (v1)'

const PURPOSE =
  "Links a Roost community member to this Nido account. Community members check it against the account's current signers."

/** Only testnet. Roost does not link mainnet accounts. */
export type NidoLinkNetwork = 'testnet'

export interface NidoLinkStatement {
  network: NidoLinkNetwork
  /** Nido smart account address (C…). */
  account: string
  /** The Roost community's team id, shared by every member. */
  community: string
  /** The Roost member's user id. */
  member: string
  /** The member's public signing key on the community's sigchain. */
  memberKey: string
  issuedAt: Date
  expiresAt: Date
}

/** How long a new link lasts unless the caller says otherwise. */
export const NIDO_LINK_DEFAULT_LIFETIME_DAYS = 90
/** The longest validity a statement may claim. */
export const NIDO_LINK_MAX_LIFETIME_DAYS = 366

const DAY_MS = 24 * 60 * 60 * 1000
/** Printable ASCII without spaces, as ids and keys are. Keeps every field on one line. */
const VALUE_RE = /^[\x21-\x7e]{1,128}$/
const TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/
const ACCOUNT_RE = /^C[A-Z2-7]{55}$/

const FIELD_NAMES = ['network', 'account', 'community', 'member', 'member-key', 'issued', 'expires'] as const

function formatTimestamp(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z')
}

function parseTimestamp(value: string): Date | null {
  if (!TIMESTAMP_RE.test(value)) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime()) || formatTimestamp(date) !== value) return null
  return date
}

function fieldProblem(s: NidoLinkStatement): string | undefined {
  if (s.network !== 'testnet') return 'Only testnet accounts can be linked'
  if (!ACCOUNT_RE.test(s.account)) return 'The account is not a Stellar contract address'
  for (const [name, value] of [
    ['community', s.community],
    ['member', s.member],
    ['member-key', s.memberKey],
  ] as const) {
    if (typeof value !== 'string' || !VALUE_RE.test(value)) return `The ${name} field is malformed`
  }
  if (!(s.issuedAt instanceof Date) || Number.isNaN(s.issuedAt.getTime())) return 'The issue time is malformed'
  if (!(s.expiresAt instanceof Date) || Number.isNaN(s.expiresAt.getTime())) return 'The expiry is malformed'
  if (s.issuedAt.getTime() % 1000 !== 0 || s.expiresAt.getTime() % 1000 !== 0) {
    return 'Times must be whole seconds'
  }
  const lifetime = s.expiresAt.getTime() - s.issuedAt.getTime()
  if (lifetime <= 0) return 'The link expires before it was issued'
  if (lifetime > NIDO_LINK_MAX_LIFETIME_DAYS * DAY_MS) {
    return `A link may last at most ${NIDO_LINK_MAX_LIFETIME_DAYS} days`
  }
  return undefined
}

/** The canonical text for `statement`. Throws if a field is not encodable. */
export function encodeNidoLinkStatement(statement: NidoLinkStatement): string {
  const problem = fieldProblem(statement)
  if (problem) throw new Error(problem)
  return [
    NIDO_LINK_STATEMENT_HEADER,
    PURPOSE,
    `network: ${statement.network}`,
    `account: ${statement.account}`,
    `community: ${statement.community}`,
    `member: ${statement.member}`,
    `member-key: ${statement.memberKey}`,
    `issued: ${formatTimestamp(statement.issuedAt)}`,
    `expires: ${formatTimestamp(statement.expiresAt)}`,
  ].join('\n')
}

export type ParsedNidoLinkStatement = { ok: true; statement: NidoLinkStatement } | { ok: false; error: string }

/** Parse canonical statement text. Anything that is not byte-for-byte canonical is refused. */
export function parseNidoLinkStatement(text: string): ParsedNidoLinkStatement {
  if (typeof text !== 'string') return { ok: false, error: 'The statement is not text' }
  const lines = text.split('\n')
  if (lines[0] !== NIDO_LINK_STATEMENT_HEADER) return { ok: false, error: 'Not a Roost account link statement' }
  if (lines.length !== 2 + FIELD_NAMES.length || lines[1] !== PURPOSE) {
    return { ok: false, error: 'The statement does not have the expected lines' }
  }
  const values: string[] = []
  for (let i = 0; i < FIELD_NAMES.length; i++) {
    const prefix = `${FIELD_NAMES[i]}: `
    const line = lines[i + 2]
    if (!line.startsWith(prefix)) return { ok: false, error: `Expected the ${FIELD_NAMES[i]} field` }
    values.push(line.slice(prefix.length))
  }
  const [network, account, community, member, memberKey, issued, expires] = values
  const issuedAt = parseTimestamp(issued)
  const expiresAt = parseTimestamp(expires)
  if (!issuedAt || !expiresAt) return { ok: false, error: 'A time in the statement is malformed' }
  const statement: NidoLinkStatement = {
    network: network as NidoLinkNetwork,
    account,
    community,
    member,
    memberKey,
    issuedAt,
    expiresAt,
  }
  const problem = fieldProblem(statement)
  if (problem) return { ok: false, error: problem }
  if (encodeNidoLinkStatement(statement) !== text) return { ok: false, error: 'The statement is not canonical' }
  return { ok: true, statement }
}

export interface NewNidoLinkStatementInput {
  account: string
  community: string
  member: string
  memberKey: string
  now: Date
  lifetimeDays?: number
}

/** A fresh testnet statement issued at `now` (rounded down to the second). */
export function newNidoLinkStatement(input: NewNidoLinkStatementInput): NidoLinkStatement {
  const issuedAt = new Date(Math.floor(input.now.getTime() / 1000) * 1000)
  const days = input.lifetimeDays ?? NIDO_LINK_DEFAULT_LIFETIME_DAYS
  return {
    network: 'testnet',
    account: input.account,
    community: input.community,
    member: input.member,
    memberKey: input.memberKey,
    issuedAt,
    expiresAt: new Date(issuedAt.getTime() + days * DAY_MS),
  }
}
