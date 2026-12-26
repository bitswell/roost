import { decodeScVal, encodeViewCallEnvelope, readNidoAccountSigners, simulateContractView } from './soroban'
import { contractAddressBytes, encodeStrKey, isContractAddress, STRKEY_VERSION } from './strkey'

// A real Perch account on Stellar testnet and its configuration() as the public RPC server
// returned it (simulateTransaction, ledger 6458629). Public chain data.
const ACCOUNT = 'CA5XA53MUPHG44ABIGU5F6RG6Y3RCWYO4H6WZHXKMRM7ZL7IGF6LIXCY'
const CONFIGURATION_XDR =
  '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'
// The envelope the RPC server accepted for that call.
const CONFIGURATION_CALL =
  'AAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGQAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAYAAAAAAAAAAE7cHdso85ucAFBqdL6JvY3EVsO4f1snupkWfyv6DF8tAAAAA1jb25maWd1cmF0aW9uAAAAAAAAAAAAAAAAAAAAAAAAAA=='

const fromBase64 = (s: string): Uint8Array => Uint8Array.from(Buffer.from(s, 'base64'))

function fakeRpc(result: unknown, status = 200): { fetch: typeof fetch; requests: any[] } {
  const requests: any[] = []
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)))
    return { ok: status === 200, status, json: async () => result } as Response
  }) as unknown as typeof fetch
  return { fetch: fetchImpl, requests }
}

describe('strkey', () => {
  it('round-trips contract and account addresses', () => {
    const bytes = contractAddressBytes(ACCOUNT)!
    expect(bytes).toHaveLength(32)
    expect(encodeStrKey(STRKEY_VERSION.contract, bytes)).toBe(ACCOUNT)
    expect(encodeStrKey(STRKEY_VERSION.account, new Uint8Array(32))).toBe(
      'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF'
    )
    expect(isContractAddress('GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF')).toBe(false)
  })
})

describe('encodeViewCallEnvelope', () => {
  it('builds the envelope the RPC server accepts', () => {
    expect(Buffer.from(encodeViewCallEnvelope(ACCOUNT, 'configuration')).toString('base64')).toBe(CONFIGURATION_CALL)
  })

  it('refuses bad input', () => {
    expect(() => encodeViewCallEnvelope('GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF', 'x')).toThrow()
    expect(() => encodeViewCallEnvelope(ACCOUNT, 'not a symbol')).toThrow()
  })
})

describe('decodeScVal', () => {
  it('decodes a live account configuration', () => {
    const config = decodeScVal(fromBase64(CONFIGURATION_XDR)) as any
    expect(config.revision).toBe(BigInt(1))
    expect(config.recovery_rule).toBeNull()
    const admin = config.rules.find((r: any) => r.name === 'admin')
    expect(admin.context_type).toEqual(['CallContract', ACCOUNT])
    expect(admin.recovery).toBe(false)
    expect(admin.signers[0][0]).toBe('External')
    expect(admin.signers[0][1]).toBe('CBV6XVWKCCQ6QKRB4VKSKKRSNUVPBFWKSBMKDLPXEMKTYH5CJ3N52264')
    expect(admin.signers[0][2]).toBeInstanceOf(Uint8Array)
  })

  it('refuses truncated or padded input', () => {
    const bytes = fromBase64(CONFIGURATION_XDR)
    expect(() => decodeScVal(bytes.subarray(0, bytes.length - 4))).toThrow()
    const padded = new Uint8Array(bytes.length + 4)
    padded.set(bytes)
    expect(() => decodeScVal(padded)).toThrow('trailing')
  })

  it('decodes scalars', () => {
    // u32 7, i64 -2, void, bool true, symbol "ab"
    expect(decodeScVal(Uint8Array.from([0, 0, 0, 3, 0, 0, 0, 7]))).toBe(7)
    expect(decodeScVal(Uint8Array.from([0, 0, 0, 6, 255, 255, 255, 255, 255, 255, 255, 254]))).toBe(BigInt(-2))
    expect(decodeScVal(Uint8Array.from([0, 0, 0, 1]))).toBeNull()
    expect(decodeScVal(Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 1]))).toBe(true)
    expect(decodeScVal(Uint8Array.from([0, 0, 0, 15, 0, 0, 0, 2, 97, 98, 0, 0]))).toBe('ab')
  })
})

describe('readNidoAccountSigners', () => {
  it('simulates configuration() and keeps the signers that govern the account', async () => {
    const rpc = fakeRpc({
      jsonrpc: '2.0',
      id: 1,
      result: { latestLedger: 6458629, results: [{ xdr: CONFIGURATION_XDR }] },
    })
    const signers = await readNidoAccountSigners(ACCOUNT, { fetch: rpc.fetch })
    expect(rpc.requests[0].method).toBe('simulateTransaction')
    expect(rpc.requests[0].params.transaction).toBe(CONFIGURATION_CALL)
    expect(signers).toEqual([
      {
        ruleId: 0,
        ruleName: 'admin',
        verifier: 'CBV6XVWKCCQ6QKRB4VKSKKRSNUVPBFWKSBMKDLPXEMKTYH5CJ3N52264',
        publicKeyHex: '18f4c5c7702def68a86c39783b1aa2efd410d8b891c9333827fa43c031f3e534',
      },
    ])
  })

  it('returns null when the contract does not exist', async () => {
    const rpc = fakeRpc({ result: { latestLedger: 1, error: 'HostError: Error(Storage, MissingValue)\n...' } })
    expect(await readNidoAccountSigners(ACCOUNT, { fetch: rpc.fetch })).toBeNull()
  })

  it('throws on other failures', async () => {
    await expect(
      readNidoAccountSigners(ACCOUNT, {
        fetch: fakeRpc({ result: { error: 'HostError: Error(WasmVm, MissingValue)' } }).fetch,
      })
    ).rejects.toThrow('simulation failed')
    await expect(simulateContractView(ACCOUNT, 'configuration', { fetch: fakeRpc({}, 503).fetch })).rejects.toThrow(
      '503'
    )
    await expect(
      simulateContractView(ACCOUNT, 'configuration', { fetch: fakeRpc({ error: { message: 'bad' } }).fetch })
    ).rejects.toThrow('refused')
    await expect(
      simulateContractView(ACCOUNT, 'configuration', { fetch: fakeRpc({ result: {} }).fetch })
    ).rejects.toThrow('unexpected')
  })
})
