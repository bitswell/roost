/**
 * Reading a Nido account's current signers from Stellar testnet.
 *
 * The account's `configuration()` view is simulated through a public Soroban RPC server
 * (`simulateTransaction`), which runs it against the latest ledger without submitting anything.
 * Roost carries no Stellar SDK, so this file holds the small part of Stellar's XDR that the call
 * needs: one fixed transaction envelope to send, and a decoder for the values that come back.
 * The decoded values match what stellar-base's `scValToNative` returns for the same input.
 */

import { base64UrlToBytes, bytesToBase64Url } from './assertion'
import { contractAddressBytes, encodeStrKey, STRKEY_VERSION } from './strkey'
import { nidoAccountSigners, type NidoAccountSigner } from './signers'
import type { NidoSignerReader } from './verify'

/** Stellar's public testnet RPC server. */
export const STELLAR_TESTNET_RPC_URL = 'https://soroban-testnet.stellar.org'

// ---- encoding -------------------------------------------------------------------------------

class XdrWriter {
  private readonly parts: number[] = []

  int32(value: number): this {
    this.parts.push((value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff)
    return this
  }

  int64Zero(): this {
    return this.int32(0).int32(0)
  }

  fixed(bytes: Uint8Array): this {
    for (const b of bytes) this.parts.push(b)
    return this
  }

  /** Variable-length opaque or string: length, bytes, zero padding to four bytes. */
  variable(bytes: Uint8Array): this {
    this.int32(bytes.length).fixed(bytes)
    while (this.parts.length % 4 !== 0) this.parts.push(0)
    return this
  }

  bytes(): Uint8Array {
    return Uint8Array.from(this.parts)
  }
}

const ENVELOPE_TYPE_TX = 2
const KEY_TYPE_ED25519 = 0
const PRECOND_NONE = 0
const MEMO_NONE = 0
const OPERATION_INVOKE_HOST_FUNCTION = 24
const HOST_FUNCTION_INVOKE_CONTRACT = 0
const SC_ADDRESS_CONTRACT = 1

/**
 * A transaction envelope that calls `method` on `contract` with no arguments, for simulation only.
 * The source is the all-zero account with sequence 0 and there are no signatures: the RPC server
 * simulates it as given and never submits it.
 */
export function encodeViewCallEnvelope(contract: string, method: string): Uint8Array {
  const contractId = contractAddressBytes(contract)
  if (!contractId) throw new Error(`Not a Stellar contract address: ${contract}`)
  if (!/^[A-Za-z0-9_]{1,32}$/.test(method)) throw new Error(`Not a contract method name: ${method}`)
  return new XdrWriter()
    .int32(ENVELOPE_TYPE_TX)
    .int32(KEY_TYPE_ED25519) // tx.sourceAccount
    .fixed(new Uint8Array(32))
    .int32(100) // fee
    .int64Zero() // seqNum
    .int32(PRECOND_NONE)
    .int32(MEMO_NONE)
    .int32(1) // one operation
    .int32(0) // no operation source account
    .int32(OPERATION_INVOKE_HOST_FUNCTION)
    .int32(HOST_FUNCTION_INVOKE_CONTRACT)
    .int32(SC_ADDRESS_CONTRACT)
    .fixed(contractId)
    .variable(new TextEncoder().encode(method))
    .int32(0) // no arguments
    .int32(0) // no authorization entries
    .int32(0) // tx.ext
    .int32(0) // no signatures
    .bytes()
}

// ---- decoding -------------------------------------------------------------------------------

class XdrReader {
  private offset = 0
  private readonly view: DataView

  constructor(private readonly buf: Uint8Array) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  }

  private need(n: number): void {
    if (this.offset + n > this.buf.length) throw new Error('The value ends early')
  }

  uint32(): number {
    this.need(4)
    const v = this.view.getUint32(this.offset)
    this.offset += 4
    return v
  }

  int32(): number {
    this.need(4)
    const v = this.view.getInt32(this.offset)
    this.offset += 4
    return v
  }

  uint64(): bigint {
    this.need(8)
    const v = this.view.getBigUint64(this.offset)
    this.offset += 8
    return v
  }

  int64(): bigint {
    this.need(8)
    const v = this.view.getBigInt64(this.offset)
    this.offset += 8
    return v
  }

  fixed(n: number): Uint8Array {
    this.need(n)
    const out = this.buf.slice(this.offset, this.offset + n)
    this.offset += n
    return out
  }

  variable(): Uint8Array {
    const length = this.uint32()
    const out = this.fixed(length)
    this.offset += (4 - (length % 4)) % 4
    return out
  }

  bool(): boolean {
    const v = this.uint32()
    if (v > 1) throw new Error('Not a boolean')
    return v === 1
  }

  done(): boolean {
    return this.offset === this.buf.length
  }
}

const SCV = {
  BOOL: 0,
  VOID: 1,
  U32: 3,
  I32: 4,
  U64: 5,
  I64: 6,
  TIMEPOINT: 7,
  DURATION: 8,
  U128: 9,
  I128: 10,
  BYTES: 13,
  STRING: 14,
  SYMBOL: 15,
  VEC: 16,
  MAP: 17,
  ADDRESS: 18,
} as const

const MAX_DEPTH = 32
const utf8 = new TextDecoder('utf-8', { fatal: true })

function readAddress(r: XdrReader): string {
  const type = r.int32()
  if (type === 0) {
    if (r.int32() !== KEY_TYPE_ED25519) throw new Error('Unknown account key type')
    return encodeStrKey(STRKEY_VERSION.account, r.fixed(32))
  }
  if (type === SC_ADDRESS_CONTRACT) return encodeStrKey(STRKEY_VERSION.contract, r.fixed(32))
  throw new Error(`Unsupported address type ${type}`)
}

function readScVal(r: XdrReader, depth: number): unknown {
  if (depth > MAX_DEPTH) throw new Error('The value is nested too deeply')
  const type = r.int32()
  switch (type) {
    case SCV.BOOL:
      return r.bool()
    case SCV.VOID:
      return null
    case SCV.U32:
      return r.uint32()
    case SCV.I32:
      return r.int32()
    case SCV.U64:
    case SCV.TIMEPOINT:
    case SCV.DURATION:
      return r.uint64()
    case SCV.I64:
      return r.int64()
    case SCV.U128: {
      const hi = r.uint64()
      return (hi << BigInt(64)) | r.uint64()
    }
    case SCV.I128: {
      const hi = r.int64()
      return (hi << BigInt(64)) | r.uint64()
    }
    case SCV.BYTES:
      return r.variable()
    case SCV.STRING:
    case SCV.SYMBOL:
      return utf8.decode(r.variable())
    case SCV.VEC: {
      if (!r.bool()) return null
      const n = r.uint32()
      const out: unknown[] = []
      for (let i = 0; i < n; i++) out.push(readScVal(r, depth + 1))
      return out
    }
    case SCV.MAP: {
      if (!r.bool()) return null
      const n = r.uint32()
      const out: Record<string, unknown> = {}
      for (let i = 0; i < n; i++) {
        const key = readScVal(r, depth + 1)
        if (typeof key !== 'string' && typeof key !== 'number' && typeof key !== 'bigint') {
          throw new Error('Unsupported map key')
        }
        out[String(key)] = readScVal(r, depth + 1)
      }
      return out
    }
    case SCV.ADDRESS:
      return readAddress(r)
    default:
      throw new Error(`Unsupported value type ${type}`)
  }
}

/**
 * Decode an `SCVal` to plain data: maps with symbol keys become objects, vectors arrays (an enum
 * variant is `[name, ...values]`), bytes `Uint8Array`, 64- and 128-bit integers `bigint`, addresses
 * their G… or C… strings, and void `null`.
 */
export function decodeScVal(bytes: Uint8Array): unknown {
  const r = new XdrReader(bytes)
  const value = readScVal(r, 0)
  if (!r.done()) throw new Error('The value has trailing bytes')
  return value
}

// ---- RPC ------------------------------------------------------------------------------------

function base64Encode(bytes: Uint8Array): string {
  const url = bytesToBase64Url(bytes).replace(/-/g, '+').replace(/_/g, '/')
  return url + '='.repeat((4 - (url.length % 4)) % 4)
}

function base64Decode(text: string): Uint8Array {
  return base64UrlToBytes(text.replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_'))
}

export interface SorobanViewResult {
  value: unknown
  latestLedger: number
}

export interface SorobanRpcOptions {
  rpcUrl?: string
  fetch?: typeof fetch
  /** Milliseconds before giving up. */
  timeoutMs?: number
}

/** Thrown when the contract has no instance on the network, so it does not exist (or expired). */
export class ContractNotFoundError extends Error {
  constructor(contract: string) {
    super(`No contract at ${contract}`)
    this.name = 'ContractNotFoundError'
  }
}

// What a simulation reports when the contract's instance entry is missing from the ledger.
const MISSING_CONTRACT_RE = /Error\(Storage, MissingValue\)/

/** Simulate an argument-less view call and decode its return value. */
export async function simulateContractView(
  contract: string,
  method: string,
  options: SorobanRpcOptions = {}
): Promise<SorobanViewResult> {
  const doFetch = options.fetch ?? globalThis.fetch
  if (typeof doFetch !== 'function') throw new Error('fetch is not available')
  const controller = typeof AbortController === 'function' ? new AbortController() : undefined
  const timer = controller ? setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000) : undefined
  let body: any
  try {
    const response = await doFetch(options.rpcUrl ?? STELLAR_TESTNET_RPC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'simulateTransaction',
        params: { transaction: base64Encode(encodeViewCallEnvelope(contract, method)) },
      }),
      signal: controller?.signal,
    })
    if (!response.ok) throw new Error(`The RPC server answered ${response.status}`)
    body = await response.json()
  } finally {
    if (timer) clearTimeout(timer)
  }
  if (body?.error) throw new Error(`The RPC server refused the request: ${body.error.message ?? 'unknown error'}`)
  const result = body?.result
  if (typeof result?.error === 'string') {
    if (MISSING_CONTRACT_RE.test(result.error)) throw new ContractNotFoundError(contract)
    throw new Error(`The simulation failed: ${result.error.split('\n')[0]}`)
  }
  const xdr = result?.results?.[0]?.xdr
  const latestLedger = result?.latestLedger
  if (typeof xdr !== 'string' || typeof latestLedger !== 'number') {
    throw new Error('The RPC server sent an unexpected answer')
  }
  return { value: decodeScVal(base64Decode(xdr)), latestLedger }
}

/** The account's current signers, or `null` when the account does not exist on the network. */
export async function readNidoAccountSigners(
  account: string,
  options: SorobanRpcOptions = {}
): Promise<NidoAccountSigner[] | null> {
  let view: SorobanViewResult
  try {
    view = await simulateContractView(account, 'configuration', options)
  } catch (e) {
    if (e instanceof ContractNotFoundError) return null
    throw e
  }
  return nidoAccountSigners(view.value, account, view.latestLedger)
}

/** A {@link NidoSignerReader} backed by a Soroban RPC server (testnet by default). */
export function sorobanSignerReader(options: SorobanRpcOptions = {}): NidoSignerReader {
  return account => readNidoAccountSigners(account, options)
}
