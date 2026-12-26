/**
 * The one-to-one call state machine.
 *
 * `reduceCall` is pure: given the current state, what just happened and a little context (who and
 * where this device is, whether a relay is configured, the time) it returns the next state and the
 * effects to carry out — signals to send, media to start or stop. The app runs the effects and feeds
 * what they produce (a session description, candidates, "connected") back in as events. Keeping
 * every protocol decision here means the rules can be tested without WebRTC or a network.
 *
 * Call flow:
 *
 *   caller                          callee (every device of theirs rings)
 *   place  ── ring ──────────────▶  incoming
 *          ◀────────────── accept   accept      (or decline, with a reason)
 *   offer  ── offer ─────────────▶
 *          ◀────────────── answer
 *          ◀──── ice (late candidates) ────▶
 *   connected ◀═══ media through the relays ═══▶ connected
 *   hangup ── hangup ────────────▶  ended
 */
import {
  CALL_SIGNAL_VERSION,
  MAX_CANDIDATES,
  type CallIceCandidate,
  type CallSignal,
  type CallSignalReason,
} from './callSignal'
import { isRelayCandidate, keepOnlyRelayCandidates } from './turnCredentials'

export type CallPhase = 'idle' | 'outgoing' | 'incoming' | 'connecting' | 'active' | 'ended'

export type CallEndReason =
  | 'hung-up'
  | 'remote-hung-up'
  | 'declined'
  | 'declined-by-me'
  | 'busy'
  | 'no-answer'
  | 'missed'
  | 'no-relay'
  | 'remote-no-relay'
  | 'failed'
  | 'media-unavailable'
  | 'remote-media-unavailable'
  | 'answered-elsewhere'

export interface CallState {
  phase: CallPhase
  callId?: string
  /** The DM the call belongs to. Every signal for this call travels in it. */
  channelId?: string
  peerUserId?: string
  /** The peer's device session id, once known (the caller's from its ring, the callee's from its accept). */
  peerDevice?: string
  role?: 'caller' | 'callee'
  video?: boolean
  /** When the current phase began, ms. */
  since?: number
  connectedAt?: number
  endReason?: CallEndReason
}

export const IDLE_CALL: CallState = { phase: 'idle' }

export interface CallContext {
  userId: string
  /** This device's session id. */
  device: string
  relayConfigured: boolean
  /** ms */
  now: number
}

export type CallEvent =
  | { type: 'place'; callId: string; channelId: string; peerUserId: string; video: boolean }
  | { type: 'accept' }
  | { type: 'decline' }
  | { type: 'hangup' }
  | { type: 'dismiss' }
  | { type: 'tick' }
  /** A signal from a DM. `sentAt` is the message's creation time, ms. */
  | { type: 'signal'; signal: CallSignal; senderUserId: string; channelId: string; sentAt: number }
  | { type: 'local-description'; kind: 'offer' | 'answer'; sdp: string }
  | { type: 'local-candidates'; candidates: CallIceCandidate[] }
  | { type: 'connected' }
  | { type: 'connection-failed' }
  | { type: 'media-unavailable' }

export type CallEffect =
  | { type: 'send'; channelId: string; signal: CallSignal }
  /** Open the microphone, and the camera when `video`. */
  | { type: 'start-media'; video: boolean }
  /** Build the relay-only peer connection. The caller's side then makes the offer. */
  | { type: 'start-peer'; role: 'caller' | 'callee' }
  | { type: 'remote-description'; kind: 'offer' | 'answer'; sdp: string }
  | { type: 'remote-candidates'; candidates: CallIceCandidate[] }
  /** Close the peer connection and release the microphone and camera. */
  | { type: 'teardown' }

export interface CallTransition {
  state: CallState
  effects: CallEffect[]
}

/** How long a call rings before the caller gives up. */
export const RING_TIMEOUT_MS = 45_000
/** How long setup may take after an answer. DMs travel over Tor, so a round trip can take seconds. */
export const CONNECT_TIMEOUT_MS = 60_000
/**
 * Signals older than this are history, not news: they are replayed when a device catches up on a
 * DM, and must not ring or touch a call. Allows for some clock difference between the two devices.
 */
export const MAX_SIGNAL_AGE_MS = 60_000

const ACTIVE_PHASES: CallPhase[] = ['outgoing', 'incoming', 'connecting', 'active']

export const isCallInProgress = (state: CallState): boolean => ACTIVE_PHASES.includes(state.phase)

const unchanged = (state: CallState): CallTransition => ({ state, effects: [] })

const signal = (
  state: CallState,
  ctx: CallContext,
  kind: CallSignal['kind'],
  extra: Partial<CallSignal> = {}
): CallEffect => ({
  type: 'send',
  channelId: state.channelId!,
  signal: { v: CALL_SIGNAL_VERSION, kind, callId: state.callId!, from: ctx.device, ...extra },
})

const toPeer = (state: CallState): Partial<CallSignal> => (state.peerDevice ? { to: state.peerDevice } : {})

const end = (
  state: CallState,
  ctx: CallContext,
  endReason: CallEndReason,
  effects: CallEffect[] = []
): CallTransition => ({
  state: { ...state, phase: 'ended', endReason, since: ctx.now },
  effects: [...effects, { type: 'teardown' }],
})

const remoteEndReason = (reason: CallSignalReason | undefined, fallback: CallEndReason): CallEndReason => {
  switch (reason) {
    case 'busy':
      return 'busy'
    case 'no-relay':
      return 'remote-no-relay'
    case 'media-unavailable':
      return 'remote-media-unavailable'
    case 'failed':
      return 'failed'
    default:
      return fallback
  }
}

const chunk = <T>(items: T[], size: number): T[][] => {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

function reduceSignal(
  state: CallState,
  event: Extract<CallEvent, { type: 'signal' }>,
  ctx: CallContext
): CallTransition {
  const { signal: s, senderUserId, channelId, sentAt } = event

  // Our own signal coming back to us through the DM.
  if (s.from === ctx.device) return unchanged(state)
  // History, or a clock far ahead of ours.
  if (ctx.now - sentAt > MAX_SIGNAL_AGE_MS || sentAt - ctx.now > MAX_SIGNAL_AGE_MS) return unchanged(state)

  const sameCall = state.callId === s.callId && state.channelId === channelId

  if (senderUserId === ctx.userId) {
    // Another of this user's devices answered or declined the call ringing here.
    if (state.phase === 'incoming' && sameCall && (s.kind === 'accept' || s.kind === 'decline')) {
      return end(state, ctx, 'answered-elsewhere')
    }
    return unchanged(state)
  }

  if (s.to != null && s.to !== ctx.device) {
    // The caller is talking to another of this user's devices, so that one answered.
    if (state.phase === 'incoming' && sameCall && state.peerUserId === senderUserId) {
      return end(state, ctx, 'answered-elsewhere')
    }
    return unchanged(state)
  }

  if (s.kind === 'ring') {
    if (state.phase === 'idle' || state.phase === 'ended') {
      return {
        state: {
          phase: 'incoming',
          callId: s.callId,
          channelId,
          peerUserId: senderUserId,
          peerDevice: s.from,
          role: 'callee',
          video: s.video === true,
          since: ctx.now,
        },
        effects: [],
      }
    }
    if (sameCall) return unchanged(state)
    // Both sides called each other at once. The call with the lower id wins on both devices: the
    // other side drops its own call and rings with ours, and this side ignores the losing ring.
    if (state.phase === 'outgoing' && state.peerUserId === senderUserId && state.channelId === channelId) {
      if (s.callId < state.callId!) {
        const cancel = signal(state, ctx, 'hangup', { reason: 'cancelled' })
        return {
          state: {
            phase: 'incoming',
            callId: s.callId,
            channelId,
            peerUserId: senderUserId,
            peerDevice: s.from,
            role: 'callee',
            video: s.video === true,
            since: ctx.now,
          },
          effects: [cancel, { type: 'teardown' }],
        }
      }
      return unchanged(state)
    }
    return {
      state,
      effects: [
        {
          type: 'send',
          channelId,
          signal: {
            v: CALL_SIGNAL_VERSION,
            kind: 'decline',
            callId: s.callId,
            from: ctx.device,
            to: s.from,
            reason: 'busy',
          },
        },
      ],
    }
  }

  if (!sameCall || state.peerUserId !== senderUserId) return unchanged(state)
  const fromPeerDevice = state.peerDevice === s.from

  switch (s.kind) {
    case 'accept':
      if (state.phase !== 'outgoing') return unchanged(state)
      return {
        state: { ...state, phase: 'connecting', peerDevice: s.from, since: ctx.now },
        effects: [{ type: 'start-peer', role: 'caller' }],
      }
    case 'decline':
      if (state.phase !== 'outgoing') return unchanged(state)
      return end(state, ctx, remoteEndReason(s.reason, 'declined'))
    case 'offer':
      if (state.phase !== 'connecting' || state.role !== 'callee' || !fromPeerDevice) return unchanged(state)
      return { state, effects: [{ type: 'remote-description', kind: 'offer', sdp: keepOnlyRelayCandidates(s.sdp!) }] }
    case 'answer':
      if (state.phase !== 'connecting' || state.role !== 'caller' || !fromPeerDevice) return unchanged(state)
      return { state, effects: [{ type: 'remote-description', kind: 'answer', sdp: keepOnlyRelayCandidates(s.sdp!) }] }
    case 'ice': {
      if ((state.phase !== 'connecting' && state.phase !== 'active') || !fromPeerDevice) return unchanged(state)
      const candidates = s.candidates!.filter(c => isRelayCandidate(c.candidate))
      if (candidates.length === 0) return unchanged(state)
      return { state, effects: [{ type: 'remote-candidates', candidates }] }
    }
    case 'hangup':
      if (state.phase === 'incoming') return end(state, ctx, 'missed')
      if (state.phase === 'outgoing') return end(state, ctx, remoteEndReason(s.reason, 'declined'))
      if ((state.phase === 'connecting' || state.phase === 'active') && fromPeerDevice) {
        return end(state, ctx, remoteEndReason(s.reason, 'remote-hung-up'))
      }
      return unchanged(state)
    default:
      return unchanged(state)
  }
}

export function reduceCall(state: CallState, event: CallEvent, ctx: CallContext): CallTransition {
  switch (event.type) {
    case 'place': {
      if (isCallInProgress(state)) return unchanged(state)
      const placed: CallState = {
        phase: 'outgoing',
        callId: event.callId,
        channelId: event.channelId,
        peerUserId: event.peerUserId,
        role: 'caller',
        video: event.video,
        since: ctx.now,
      }
      // Relay-only, always: with no relay there is no call, never a direct connection.
      if (!ctx.relayConfigured) return { state: { ...placed, phase: 'ended', endReason: 'no-relay' }, effects: [] }
      return {
        state: placed,
        effects: [{ type: 'start-media', video: event.video }, signal(placed, ctx, 'ring', { video: event.video })],
      }
    }

    case 'accept': {
      if (state.phase !== 'incoming') return unchanged(state)
      if (!ctx.relayConfigured) {
        return end(state, ctx, 'no-relay', [signal(state, ctx, 'decline', { ...toPeer(state), reason: 'no-relay' })])
      }
      return {
        state: { ...state, phase: 'connecting', since: ctx.now },
        effects: [
          { type: 'start-media', video: state.video === true },
          { type: 'start-peer', role: 'callee' },
          signal(state, ctx, 'accept', toPeer(state)),
        ],
      }
    }

    case 'decline':
      if (state.phase !== 'incoming') return unchanged(state)
      return end(state, ctx, 'declined-by-me', [signal(state, ctx, 'decline', toPeer(state))])

    case 'hangup':
      switch (state.phase) {
        case 'incoming':
          return end(state, ctx, 'declined-by-me', [signal(state, ctx, 'decline', toPeer(state))])
        case 'outgoing':
          return end(state, ctx, 'hung-up', [signal(state, ctx, 'hangup', { reason: 'cancelled' })])
        case 'connecting':
        case 'active':
          return end(state, ctx, 'hung-up', [signal(state, ctx, 'hangup', toPeer(state))])
        default:
          return unchanged(state)
      }

    case 'dismiss':
      return state.phase === 'ended' ? { state: IDLE_CALL, effects: [] } : unchanged(state)

    case 'tick': {
      const elapsed = ctx.now - (state.since ?? ctx.now)
      if (state.phase === 'outgoing' && elapsed > RING_TIMEOUT_MS) {
        return end(state, ctx, 'no-answer', [signal(state, ctx, 'hangup', { reason: 'no-answer' })])
      }
      // The caller's own timeout normally ends this first; this covers a caller that vanished.
      if (state.phase === 'incoming' && elapsed > RING_TIMEOUT_MS + 5_000) return end(state, ctx, 'missed')
      if (state.phase === 'connecting' && elapsed > CONNECT_TIMEOUT_MS) {
        return end(state, ctx, 'failed', [signal(state, ctx, 'hangup', { ...toPeer(state), reason: 'failed' })])
      }
      return unchanged(state)
    }

    case 'signal':
      return reduceSignal(state, event, ctx)

    case 'local-description': {
      const expected = state.role === 'caller' ? 'offer' : 'answer'
      if (state.phase !== 'connecting' || event.kind !== expected || !state.peerDevice) return unchanged(state)
      return {
        state,
        effects: [signal(state, ctx, event.kind, { to: state.peerDevice, sdp: keepOnlyRelayCandidates(event.sdp) })],
      }
    }

    case 'local-candidates': {
      if ((state.phase !== 'connecting' && state.phase !== 'active') || !state.peerDevice) return unchanged(state)
      const relayOnly = event.candidates.filter(c => isRelayCandidate(c.candidate))
      return {
        state,
        effects: chunk(relayOnly, MAX_CANDIDATES).map(candidates =>
          signal(state, ctx, 'ice', { to: state.peerDevice, candidates })
        ),
      }
    }

    case 'connected':
      if (state.phase !== 'connecting') return unchanged(state)
      return { state: { ...state, phase: 'active', connectedAt: ctx.now, since: ctx.now }, effects: [] }

    case 'connection-failed':
      if (state.phase !== 'connecting' && state.phase !== 'active') return unchanged(state)
      return end(state, ctx, 'failed', [signal(state, ctx, 'hangup', { ...toPeer(state), reason: 'failed' })])

    case 'media-unavailable':
      if (state.phase === 'outgoing') {
        return end(state, ctx, 'media-unavailable', [signal(state, ctx, 'hangup', { reason: 'media-unavailable' })])
      }
      if (state.phase === 'connecting' || state.phase === 'active') {
        return end(state, ctx, 'media-unavailable', [
          signal(state, ctx, 'hangup', { ...toPeer(state), reason: 'media-unavailable' }),
        ])
      }
      return unchanged(state)

    default:
      return unchanged(state)
  }
}

/** What to tell the user when a call ends. */
export const callEndReasonText: Record<CallEndReason, string> = {
  'hung-up': 'Call ended',
  'remote-hung-up': 'Call ended',
  declined: 'Call declined',
  'declined-by-me': 'Call declined',
  busy: 'They are on another call',
  'no-answer': 'No answer',
  missed: 'Missed call',
  'no-relay': 'Calls need a relay. Set up a TURN server in Settings → Calls.',
  'remote-no-relay': 'They have no relay set up, so they cannot take calls yet.',
  failed: 'Could not connect through the relay',
  'media-unavailable': 'Roost could not use your microphone or camera',
  'remote-media-unavailable': 'They could not use their microphone or camera',
  'answered-elsewhere': 'Answered on another device',
}
