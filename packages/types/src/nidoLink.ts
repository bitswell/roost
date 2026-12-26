/**
 * Roost: a member's signed link to a Nido smart account.
 *
 * The statement and its encoding are defined in `@quiet/common` (`nidoLink/statement.ts`).
 * See docs/roost/DESIGN-NOTES.md, section 2.
 */
export interface NidoLinkProof {
  /** Format version of this record. */
  version: 1
  /** The canonical statement text, exactly as the Nido account signed it. */
  statement: string
  /** What Nido's `/sign/?kind=message` page returned: a base64url-encoded JSON WebAuthn assertion. */
  signedMessage: string
}
