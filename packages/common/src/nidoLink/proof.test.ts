import { nidoLinkFieldProblem } from './proof'

describe('nidoLinkFieldProblem', () => {
  const ok = { version: 1, statement: 'Roost account link (v1)\n…', signedMessage: 'eyJ0eXBlIjoi' }

  it('accepts a well-formed record, null and absence', () => {
    expect(nidoLinkFieldProblem(ok)).toBeUndefined()
    expect(nidoLinkFieldProblem(null)).toBeUndefined()
    expect(nidoLinkFieldProblem(undefined)).toBeUndefined()
  })

  it('refuses other shapes', () => {
    expect(nidoLinkFieldProblem('link')).toBe('The Nido link is not a record')
    expect(nidoLinkFieldProblem([ok])).toBe('The Nido link is not a record')
    expect(nidoLinkFieldProblem({ ...ok, extra: true })).toBe('The Nido link has unexpected fields')
    expect(nidoLinkFieldProblem({ version: 1, statement: 'x' })).toBe('The Nido link has unexpected fields')
    expect(nidoLinkFieldProblem({ ...ok, version: 2 })).toBe('The Nido link has an unknown version')
    expect(nidoLinkFieldProblem({ ...ok, statement: 7 })).toBe('The Nido link statement is malformed')
    expect(nidoLinkFieldProblem({ ...ok, signedMessage: null })).toBe('The Nido link signature is malformed')
  })

  it('bounds the size of what a peer can store', () => {
    expect(nidoLinkFieldProblem({ ...ok, statement: 'x'.repeat(2049) })).toBe('The Nido link statement is malformed')
    expect(nidoLinkFieldProblem({ ...ok, signedMessage: 'x'.repeat(8193) })).toBe(
      'The Nido link signature is malformed'
    )
  })
})
