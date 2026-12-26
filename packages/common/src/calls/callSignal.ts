/**
 * Roost call signalling: the messages two peers exchange to set up a one-to-one call.
 *
 * Every signal travels as an ordinary end-to-end-encrypted DM (`MessageType.RoostCall`), so there
 * is no signalling server. The message text is the JSON encoding of one `CallSignal`. Signals are
 * stored in the DM's history like any other message but never shown in the chat.
 *
 * This module only encodes and checks the wire format. It trusts nothing it parses: a signal comes
 * from another member's device and is refused unless every field has the expected shape and size.
 */
import { MessageType, type ChannelMessage } from '@quiet/types'

export const CALL_SIGNAL_VERSION = 1

export type CallSignalKind = 'ring' | 'accept' | 'decline' | 'offer' | 'answer' | 'ice' | 'hangup'

const KINDS: readonly CallSignalKind[] = ['ring', 'accept', 'decline', 'offer', 'answer', 'ice', 'hangup']

/** Why a call was declined or hung up, as told to the other side. */
export type CallSignalReason = 'busy' | 'no-relay' | 'no-answer' | 'failed' | 'media-unavailable' | 'cancelled'

const REASONS: readonly CallSignalReason[] = [
  'busy',
  'no-relay',
  'no-answer',
  'failed',
  'media-unavailable',
  'cancelled',
]

/** One ICE candidate, as `RTCIceCandidate.toJSON()` gives it. */
export interface CallIceCandidate {
  candidate: string
  sdpMid?: string | null
  sdpMLineIndex?: number | null
}

export interface CallSignal {
  v: typeof CALL_SIGNAL_VERSION
  kind: CallSignalKind
  /** Names one call. 32 lowercase hex characters, chosen at random by the caller. */
  callId: string
  /**
   * The sending device's session id: random per app launch. A user can run Roost on several
   * devices, and each of them sees every DM, so signals name the device they come from and, once a
   * device has answered, the device they are meant for.
   */
  from: string
  /** The device this signal is meant for. Absent on `ring`, which every device of the callee gets. */
  to?: string
  /** On `ring`: whether the caller wants video. */
  video?: boolean
  /** On `offer` and `answer`: the session description. */
  sdp?: string
  /** On `ice`: candidates found after the offer or answer was sent. */
  candidates?: CallIceCandidate[]
  /** On `decline` and `hangup`. */
  reason?: CallSignalReason
}

export const MAX_SDP_LENGTH = 32 * 1024
export const MAX_CANDIDATES = 32
const MAX_CANDIDATE_LENGTH = 1024
const MAX_SIGNAL_LENGTH = 64 * 1024
const ID_PATTERN = /^[0-9a-f]{32}$/

export const isCallId = (value: unknown): value is string => typeof value === 'string' && ID_PATTERN.test(value)

/** A random 128-bit id, hex, for a call id or a device session id. */
export const randomCallId = (): string => {
  const bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

export const isRoostCallMessage = (message: Pick<ChannelMessage, 'type'>): boolean =>
  message.type === MessageType.RoostCall

export const encodeCallSignal = (signal: CallSignal): string => JSON.stringify(signal)

const isCandidate = (value: unknown): value is CallIceCandidate => {
  if (!value || typeof value !== 'object') return false
  const c = value as Record<string, unknown>
  if (typeof c.candidate !== 'string' || c.candidate.length > MAX_CANDIDATE_LENGTH) return false
  if (c.sdpMid != null && (typeof c.sdpMid !== 'string' || c.sdpMid.length > 64)) return false
  if (c.sdpMLineIndex != null && !(Number.isInteger(c.sdpMLineIndex) && (c.sdpMLineIndex as number) >= 0)) {
    return false
  }
  return true
}

/**
 * Parses a DM's text into a signal, or returns null when it is not a well-formed one. Unknown
 * fields are dropped rather than carried along.
 */
export const parseCallSignal = (text: string): CallSignal | null => {
  if (typeof text !== 'string' || text.length === 0 || text.length > MAX_SIGNAL_LENGTH) return null
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  if (r.v !== CALL_SIGNAL_VERSION) return null
  if (!KINDS.includes(r.kind as CallSignalKind)) return null
  if (!isCallId(r.callId) || !isCallId(r.from)) return null
  if (r.to != null && !isCallId(r.to)) return null

  const kind = r.kind as CallSignalKind
  const signal: CallSignal = { v: CALL_SIGNAL_VERSION, kind, callId: r.callId, from: r.from }
  if (r.to != null) signal.to = r.to as string

  if (r.reason != null) {
    if (!REASONS.includes(r.reason as CallSignalReason)) return null
    signal.reason = r.reason as CallSignalReason
  }

  switch (kind) {
    case 'ring':
      if (typeof r.video !== 'boolean') return null
      signal.video = r.video
      break
    case 'offer':
    case 'answer':
      if (typeof r.sdp !== 'string' || r.sdp.length === 0 || r.sdp.length > MAX_SDP_LENGTH) return null
      if (signal.to == null) return null
      signal.sdp = r.sdp
      break
    case 'ice':
      if (!Array.isArray(r.candidates) || r.candidates.length === 0 || r.candidates.length > MAX_CANDIDATES) {
        return null
      }
      if (!r.candidates.every(isCandidate)) return null
      if (signal.to == null) return null
      signal.candidates = r.candidates.map(c => ({
        candidate: c.candidate,
        sdpMid: c.sdpMid ?? null,
        sdpMLineIndex: c.sdpMLineIndex ?? null,
      }))
      break
    case 'accept':
      if (signal.to == null) return null
      break
    default:
      break
  }
  return signal
}
