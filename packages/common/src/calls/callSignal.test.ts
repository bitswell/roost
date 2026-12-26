import { webcrypto } from 'crypto'
import { MessageType } from '@quiet/types'
import {
  encodeCallSignal,
  isCallId,
  isRoostCallMessage,
  parseCallSignal,
  randomCallId,
  type CallSignal,
} from './callSignal'

if (!globalThis.crypto) Object.defineProperty(globalThis, 'crypto', { value: webcrypto })

const A = 'a'.repeat(32)
const B = 'b'.repeat(32)
const C = 'c'.repeat(32)

const roundTrip = (signal: CallSignal) => parseCallSignal(encodeCallSignal(signal))

describe('call signals', () => {
  it('round-trips every kind', () => {
    const signals: CallSignal[] = [
      { v: 1, kind: 'ring', callId: A, from: B, video: true },
      { v: 1, kind: 'accept', callId: A, from: C, to: B },
      { v: 1, kind: 'decline', callId: A, from: C, to: B, reason: 'busy' },
      { v: 1, kind: 'offer', callId: A, from: B, to: C, sdp: 'v=0\r\n' },
      { v: 1, kind: 'answer', callId: A, from: C, to: B, sdp: 'v=0\r\n' },
      {
        v: 1,
        kind: 'ice',
        callId: A,
        from: B,
        to: C,
        candidates: [{ candidate: 'candidate:1 1 udp 2 203.0.113.1 3478 typ relay', sdpMid: '0', sdpMLineIndex: 0 }],
      },
      { v: 1, kind: 'hangup', callId: A, from: B },
    ]
    for (const signal of signals) expect(roundTrip(signal)).toEqual(signal)
  })

  it('refuses text that is not a signal', () => {
    for (const text of ['', 'hello', '[]', 'null', '{}', JSON.stringify({ v: 2, kind: 'ring', callId: A, from: B })]) {
      expect(parseCallSignal(text)).toBeNull()
    }
  })

  it('refuses malformed ids, kinds and reasons', () => {
    const base = { v: 1, kind: 'hangup', callId: A, from: B }
    expect(parseCallSignal(JSON.stringify({ ...base, callId: 'ABC' }))).toBeNull()
    expect(parseCallSignal(JSON.stringify({ ...base, from: A.toUpperCase() }))).toBeNull()
    expect(parseCallSignal(JSON.stringify({ ...base, to: 'x' }))).toBeNull()
    expect(parseCallSignal(JSON.stringify({ ...base, kind: 'transfer' }))).toBeNull()
    expect(parseCallSignal(JSON.stringify({ ...base, reason: 'whatever' }))).toBeNull()
  })

  it('requires the fields each kind carries', () => {
    expect(parseCallSignal(JSON.stringify({ v: 1, kind: 'ring', callId: A, from: B }))).toBeNull()
    expect(parseCallSignal(JSON.stringify({ v: 1, kind: 'offer', callId: A, from: B, to: C }))).toBeNull()
    // An offer, answer, accept or ice is always addressed to one device.
    expect(parseCallSignal(JSON.stringify({ v: 1, kind: 'offer', callId: A, from: B, sdp: 'v=0' }))).toBeNull()
    expect(parseCallSignal(JSON.stringify({ v: 1, kind: 'accept', callId: A, from: B }))).toBeNull()
    expect(parseCallSignal(JSON.stringify({ v: 1, kind: 'ice', callId: A, from: B, to: C, candidates: [] }))).toBeNull()
  })

  it('refuses oversized content', () => {
    const sdp = 'x'.repeat(33 * 1024)
    expect(parseCallSignal(JSON.stringify({ v: 1, kind: 'offer', callId: A, from: B, to: C, sdp }))).toBeNull()
    const candidates = Array.from({ length: 33 }, () => ({ candidate: 'candidate:1 typ relay' }))
    expect(parseCallSignal(JSON.stringify({ v: 1, kind: 'ice', callId: A, from: B, to: C, candidates }))).toBeNull()
  })

  it('drops fields it does not know', () => {
    const parsed = parseCallSignal(JSON.stringify({ v: 1, kind: 'hangup', callId: A, from: B, extra: '<script>' }))
    expect(parsed).toEqual({ v: 1, kind: 'hangup', callId: A, from: B })
  })

  it('makes random ids in the expected shape', () => {
    const id = randomCallId()
    expect(isCallId(id)).toBe(true)
    expect(randomCallId()).not.toEqual(id)
  })

  it('recognises call messages by type', () => {
    expect(isRoostCallMessage({ type: MessageType.RoostCall })).toBe(true)
    expect(isRoostCallMessage({ type: MessageType.Basic })).toBe(false)
  })
})
