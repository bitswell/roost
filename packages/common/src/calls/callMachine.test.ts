import {
  CONNECT_TIMEOUT_MS,
  IDLE_CALL,
  MAX_SIGNAL_AGE_MS,
  RING_TIMEOUT_MS,
  reduceCall,
  type CallContext,
  type CallEffect,
  type CallEvent,
  type CallState,
} from './callMachine'
import type { CallSignal } from './callSignal'

const CHANNEL = 'dm_' + '0'.repeat(64)
const ALICE = 'alice-user'
const BOB = 'bob-user'
const ALICE_LAPTOP = '1'.repeat(32)
const BOB_LAPTOP = '2'.repeat(32)
const BOB_PHONE = '3'.repeat(32)
const CALL = '5'.repeat(32)
const T0 = 1_800_000_000_000
const RELAY = 'candidate:1 1 udp 41885439 203.0.113.7 61234 typ relay raddr 0.0.0.0 rport 0'
const HOST = 'candidate:2 1 udp 2122260223 192.168.1.4 54400 typ host generation 0'

const ctx = (userId: string, device: string, over: Partial<CallContext> = {}): CallContext => ({
  userId,
  device,
  relayConfigured: true,
  now: T0,
  ...over,
})
const alice = (over?: Partial<CallContext>) => ctx(ALICE, ALICE_LAPTOP, over)
const bob = (over?: Partial<CallContext>) => ctx(BOB, BOB_LAPTOP, over)

const sent = (effects: CallEffect[]): CallSignal[] => effects.flatMap(e => (e.type === 'send' ? [e.signal] : []))

const deliver = (signal: CallSignal, senderUserId: string, sentAt = T0): CallEvent => ({
  type: 'signal',
  signal,
  senderUserId,
  channelId: CHANNEL,
  sentAt,
})

const place: CallEvent = { type: 'place', callId: CALL, channelId: CHANNEL, peerUserId: BOB, video: true }

/** Alice rings Bob; returns both sides' states and Alice's ring. */
const ringing = () => {
  const a = reduceCall(IDLE_CALL, place, alice())
  const [ring] = sent(a.effects)
  const b = reduceCall(IDLE_CALL, deliver(ring, ALICE), bob())
  return { aliceState: a.state, bobState: b.state, ring }
}

/** Bob accepts; returns both sides in `connecting`. */
const connecting = () => {
  const { aliceState, bobState } = ringing()
  const b = reduceCall(bobState, { type: 'accept' }, bob())
  const [accept] = sent(b.effects)
  const a = reduceCall(aliceState, deliver(accept, BOB), alice())
  return { aliceState: a.state, bobState: b.state, aliceEffects: a.effects, bobEffects: b.effects, accept }
}

describe('placing a call', () => {
  it('opens the media and rings the other side', () => {
    const { state, effects } = reduceCall(IDLE_CALL, place, alice())
    expect(state).toMatchObject({ phase: 'outgoing', callId: CALL, role: 'caller', video: true })
    expect(effects[0]).toEqual({ type: 'start-media', video: true })
    expect(sent(effects)).toEqual([{ v: 1, kind: 'ring', callId: CALL, from: ALICE_LAPTOP, video: true }])
  })

  it('refuses without a relay and sends nothing', () => {
    const { state, effects } = reduceCall(IDLE_CALL, place, alice({ relayConfigured: false }))
    expect(state).toMatchObject({ phase: 'ended', endReason: 'no-relay' })
    expect(effects).toEqual([])
  })

  it('does not start a second call during one', () => {
    const { aliceState } = ringing()
    expect(reduceCall(aliceState, { ...place, callId: '6'.repeat(32) }, alice()).state).toBe(aliceState)
  })
})

describe('receiving a call', () => {
  it('rings on a fresh ring', () => {
    const { bobState } = ringing()
    expect(bobState).toMatchObject({ phase: 'incoming', peerUserId: ALICE, peerDevice: ALICE_LAPTOP, video: true })
  })

  it('ignores a ring replayed from history', () => {
    const { ring } = ringing()
    const late = reduceCall(IDLE_CALL, deliver(ring, ALICE, T0 - MAX_SIGNAL_AGE_MS - 1), bob())
    expect(late.state).toBe(IDLE_CALL)
  })

  it('ignores its own signals echoed back', () => {
    const { ring } = ringing()
    expect(reduceCall(IDLE_CALL, deliver(ring, ALICE), alice()).state).toBe(IDLE_CALL)
  })

  it('answers busy during another call', () => {
    const { bobState } = ringing()
    const other: CallSignal = { v: 1, kind: 'ring', callId: '7'.repeat(32), from: '8'.repeat(32), video: false }
    const { state, effects } = reduceCall(bobState, deliver(other, 'carol-user'), bob())
    expect(state).toBe(bobState)
    expect(sent(effects)).toEqual([
      { v: 1, kind: 'decline', callId: '7'.repeat(32), from: BOB_LAPTOP, to: '8'.repeat(32), reason: 'busy' },
    ])
  })

  it('declines with a reason when there is no relay to accept with', () => {
    const { bobState } = ringing()
    const b = reduceCall(bobState, { type: 'accept' }, bob({ relayConfigured: false }))
    expect(b.state).toMatchObject({ phase: 'ended', endReason: 'no-relay' })
    expect(sent(b.effects)).toEqual([
      { v: 1, kind: 'decline', callId: CALL, from: BOB_LAPTOP, to: ALICE_LAPTOP, reason: 'no-relay' },
    ])
  })

  it('tells the caller why the callee could not answer', () => {
    const { aliceState } = ringing()
    const decline: CallSignal = {
      v: 1,
      kind: 'decline',
      callId: CALL,
      from: BOB_LAPTOP,
      to: ALICE_LAPTOP,
      reason: 'no-relay',
    }
    const a = reduceCall(aliceState, deliver(decline, BOB), alice())
    expect(a.state).toMatchObject({ phase: 'ended', endReason: 'remote-no-relay' })
    expect(a.effects).toContainEqual({ type: 'teardown' })
  })

  it('declining tells the caller', () => {
    const { aliceState, bobState } = ringing()
    const b = reduceCall(bobState, { type: 'decline' }, bob())
    expect(b.state).toMatchObject({ phase: 'ended', endReason: 'declined-by-me' })
    const a = reduceCall(aliceState, deliver(sent(b.effects)[0], BOB), alice())
    expect(a.state).toMatchObject({ phase: 'ended', endReason: 'declined' })
  })

  it('shows a missed call when the caller gives up', () => {
    const { aliceState, bobState } = ringing()
    const a = reduceCall(aliceState, { type: 'tick' }, alice({ now: T0 + RING_TIMEOUT_MS + 1 }))
    expect(a.state).toMatchObject({ phase: 'ended', endReason: 'no-answer' })
    const b = reduceCall(
      bobState,
      deliver(sent(a.effects)[0], ALICE, T0 + RING_TIMEOUT_MS + 1),
      bob({ now: T0 + RING_TIMEOUT_MS + 2 })
    )
    expect(b.state).toMatchObject({ phase: 'ended', endReason: 'missed' })
  })
})

describe('setting up and ending a call', () => {
  it('accepting opens media, builds the peer and answers the ringing device only', () => {
    const { bobState, bobEffects, accept } = connecting()
    expect(bobState).toMatchObject({ phase: 'connecting', role: 'callee' })
    expect(bobEffects).toContainEqual({ type: 'start-media', video: true })
    expect(bobEffects).toContainEqual({ type: 'start-peer', role: 'callee' })
    expect(accept).toEqual({ v: 1, kind: 'accept', callId: CALL, from: BOB_LAPTOP, to: ALICE_LAPTOP })
  })

  it('the caller builds the peer once accepted, locked to the answering device', () => {
    const { aliceState, aliceEffects } = connecting()
    expect(aliceState).toMatchObject({ phase: 'connecting', peerDevice: BOB_LAPTOP })
    expect(aliceEffects).toEqual([{ type: 'start-peer', role: 'caller' }])
  })

  it('carries the offer, answer and relay candidates between the right devices', () => {
    const { aliceState, bobState } = connecting()
    const offer = reduceCall(aliceState, { type: 'local-description', kind: 'offer', sdp: 'v=0 offer' }, alice())
    const [offerSignal] = sent(offer.effects)
    expect(offerSignal).toMatchObject({ kind: 'offer', to: BOB_LAPTOP, sdp: 'v=0 offer' })

    const atBob = reduceCall(bobState, deliver(offerSignal, ALICE), bob())
    expect(atBob.effects).toEqual([{ type: 'remote-description', kind: 'offer', sdp: 'v=0 offer' }])

    const answer = reduceCall(bobState, { type: 'local-description', kind: 'answer', sdp: 'v=0 answer' }, bob())
    const atAlice = reduceCall(aliceState, deliver(sent(answer.effects)[0], BOB), alice())
    expect(atAlice.effects).toEqual([{ type: 'remote-description', kind: 'answer', sdp: 'v=0 answer' }])

    const ice = reduceCall(
      aliceState,
      { type: 'local-candidates', candidates: [{ candidate: RELAY }, { candidate: HOST }] },
      alice()
    )
    const [iceSignal] = sent(ice.effects)
    expect(iceSignal.candidates).toEqual([{ candidate: RELAY }])
    expect(reduceCall(bobState, deliver(iceSignal, ALICE), bob()).effects).toEqual([
      { type: 'remote-candidates', candidates: [{ candidate: RELAY }] },
    ])
  })

  it('never passes a non-relay candidate on', () => {
    const { bobState } = connecting()
    const ice: CallSignal = {
      v: 1,
      kind: 'ice',
      callId: CALL,
      from: ALICE_LAPTOP,
      to: BOB_LAPTOP,
      candidates: [{ candidate: HOST }],
    }
    expect(reduceCall(bobState, deliver(ice, ALICE), bob()).effects).toEqual([])
  })

  it('ignores an offer from a device that did not ring', () => {
    const { bobState } = connecting()
    const forged: CallSignal = { v: 1, kind: 'offer', callId: CALL, from: '9'.repeat(32), to: BOB_LAPTOP, sdp: 'v=0' }
    expect(reduceCall(bobState, deliver(forged, ALICE), bob()).effects).toEqual([])
  })

  it('ignores signals for this call from anyone but the peer', () => {
    const { bobState } = connecting()
    const hangup: CallSignal = { v: 1, kind: 'hangup', callId: CALL, from: ALICE_LAPTOP, to: BOB_LAPTOP }
    expect(reduceCall(bobState, deliver(hangup, 'mallory-user'), bob()).state).toBe(bobState)
  })

  it('goes active when connected and both sides end on hang-up', () => {
    const { aliceState, bobState } = connecting()
    const active = reduceCall(aliceState, { type: 'connected' }, alice({ now: T0 + 2000 })).state
    expect(active).toMatchObject({ phase: 'active', connectedAt: T0 + 2000 })
    const a = reduceCall(active, { type: 'hangup' }, alice())
    expect(a.state).toMatchObject({ phase: 'ended', endReason: 'hung-up' })
    expect(a.effects).toContainEqual({ type: 'teardown' })
    const b = reduceCall(bobState, deliver(sent(a.effects)[0], ALICE), bob())
    expect(b.state).toMatchObject({ phase: 'ended', endReason: 'remote-hung-up' })
  })

  it('gives up when setup takes too long and tells the peer', () => {
    const { aliceState } = connecting()
    const a = reduceCall(aliceState, { type: 'tick' }, alice({ now: T0 + CONNECT_TIMEOUT_MS + 1 }))
    expect(a.state).toMatchObject({ phase: 'ended', endReason: 'failed' })
    expect(sent(a.effects)[0]).toMatchObject({ kind: 'hangup', reason: 'failed', to: BOB_LAPTOP })
  })

  it('ends when the microphone or camera cannot be opened', () => {
    const a = reduceCall(IDLE_CALL, place, alice())
    const failed = reduceCall(a.state, { type: 'media-unavailable' }, alice())
    expect(failed.state).toMatchObject({ phase: 'ended', endReason: 'media-unavailable' })
    expect(sent(failed.effects)[0]).toMatchObject({ kind: 'hangup', reason: 'media-unavailable' })
  })

  it('dismissing an ended call returns to idle', () => {
    const ended = reduceCall(IDLE_CALL, place, alice({ relayConfigured: false })).state
    expect(reduceCall(ended, { type: 'dismiss' }, alice()).state).toEqual(IDLE_CALL)
  })
})

describe('several devices and simultaneous calls', () => {
  it('stops ringing on a device when another device of the same user answers', () => {
    const { bobState: phoneState } = (() => {
      const a = reduceCall(IDLE_CALL, place, alice())
      return { bobState: reduceCall(IDLE_CALL, deliver(sent(a.effects)[0], ALICE), ctx(BOB, BOB_PHONE)).state }
    })()
    const { accept } = connecting()
    const phone = reduceCall(phoneState, deliver(accept, BOB), ctx(BOB, BOB_PHONE))
    expect(phone.state).toMatchObject({ phase: 'ended', endReason: 'answered-elsewhere' })
  })

  it('when both call at once, the lower call id wins on both sides', () => {
    const low = '1'.repeat(32)
    const high = 'f'.repeat(32)
    const aliceCall = reduceCall(IDLE_CALL, { ...place, callId: low }, alice())
    const bobCall = reduceCall(IDLE_CALL, { ...place, callId: high, peerUserId: ALICE }, bob())

    // Alice's call has the lower id: she ignores Bob's ring and keeps ringing him.
    const atAlice = reduceCall(aliceCall.state, deliver(sent(bobCall.effects)[0], BOB), alice())
    expect(atAlice.state).toBe(aliceCall.state)

    // Bob drops his call, tells Alice, and rings with hers.
    const atBob = reduceCall(bobCall.state, deliver(sent(aliceCall.effects)[0], ALICE), bob())
    expect(atBob.state).toMatchObject({ phase: 'incoming', callId: low, peerDevice: ALICE_LAPTOP })
    expect(sent(atBob.effects)).toEqual([{ v: 1, kind: 'hangup', callId: high, from: BOB_LAPTOP, reason: 'cancelled' }])
    expect(atBob.effects).toContainEqual({ type: 'teardown' })

    // Bob's cancel for his own call does not disturb Alice's.
    expect(reduceCall(atAlice.state, deliver(sent(atBob.effects)[0], BOB), alice()).state).toBe(aliceCall.state)
  })

  it('keeps state immutable', () => {
    const before: CallState = { ...IDLE_CALL }
    reduceCall(before, place, alice())
    expect(before).toEqual(IDLE_CALL)
  })
})

describe('session descriptions', () => {
  const sdp = `v=0\r\na=candidate:1 1 udp 2122260223 192.168.1.4 54400 typ host\r\na=candidate:3 1 udp 4 203.0.113.7 61234 typ relay\r\n`
  const relayOnly = `v=0\r\na=candidate:3 1 udp 4 203.0.113.7 61234 typ relay\r\n`

  it('sends only relay candidates in its own description', () => {
    const { aliceState } = connecting()
    const offer = reduceCall(aliceState, { type: 'local-description', kind: 'offer', sdp }, alice())
    expect(sent(offer.effects)[0].sdp).toBe(relayOnly)
  })

  it('applies only relay candidates from the peer description', () => {
    const { bobState } = connecting()
    const offer: CallSignal = { v: 1, kind: 'offer', callId: CALL, from: ALICE_LAPTOP, to: BOB_LAPTOP, sdp }
    expect(reduceCall(bobState, deliver(offer, ALICE), bob()).effects).toEqual([
      { type: 'remote-description', kind: 'offer', sdp: relayOnly },
    ])
  })
})
