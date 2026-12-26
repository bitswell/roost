import { combineReducers } from '@reduxjs/toolkit'
import { expectSaga } from 'redux-saga-test-plan'
import { CALL_SIGNAL_VERSION, encodeCallSignal, randomCallId, type CallSignal, type CallState } from '@quiet/common'
import { identity, messages, publicChannels } from '@quiet/state-manager'
import { ChannelType, MessageType, type ChannelMessage } from '@quiet/types'
import { StoreKeys } from '../store/store.keys'
import { callActions, callReducer, relayReducer, initialCallViewState } from './calls.slice'
import { callSelectors } from './calls.selectors'
import { handleCallEvent, incomingSignalsSaga, relayConfigurationFor, type CallDeps } from './calls.saga'

const ME = 'user-me'
const PEER = 'user-peer'
const DM = 'dm_one'
const GROUP_DM = 'dm_group'
const NOW = 1_800_000_000_000
const RELAY = { urls: 'turns:relay.example.org:5349', sharedSecret: 's3cret' }

const reducer = combineReducers({
  [StoreKeys.RoostRelay]: relayReducer,
  [StoreKeys.RoostCall]: callReducer,
})

type State = ReturnType<typeof reducer>

const CHANNELS = [
  { id: DM, name: DM, type: ChannelType.DM, memberIds: [ME, PEER] },
  { id: GROUP_DM, name: GROUP_DM, type: ChannelType.DM, memberIds: [ME, PEER, 'user-third'] },
  { id: 'general', name: 'general', type: ChannelType.CHANNEL },
]

const ownSelectors: unknown[] = Object.values(callSelectors)

/**
 * The state-manager selectors the saga reads are scoped to a community, which these tests do not
 * build. They are answered here; the saga's own slices run through the real reducers.
 */
const stateManager = {
  select({ selector }: { selector: unknown }, next: () => unknown) {
    if (selector === identity.selectors.currentIdentity) return { userId: ME }
    if (selector === publicChannels.selectors.publicChannels) return CHANNELS
    if (ownSelectors.includes(selector)) return next()
    return undefined // a user profile: none known
  },
}

const stateWith = (relay = RELAY, call: CallState = { phase: 'idle' }): State => ({
  [StoreKeys.RoostRelay]: relay,
  [StoreKeys.RoostCall]: { ...initialCallViewState, call },
})

type MockMedia = { [K in keyof CallDeps['media']]: jest.Mock }

const deps = (): Omit<CallDeps, 'media' | 'notifyIncoming'> & { media: MockMedia; notifyIncoming: jest.Mock } => ({
  media: {
    setEmitter: jest.fn(),
    startMedia: jest.fn(),
    startPeer: jest.fn(),
    setRemoteDescription: jest.fn().mockResolvedValue(undefined),
    addRemoteCandidates: jest.fn().mockResolvedValue(undefined),
    close: jest.fn(),
    setMuted: jest.fn(),
    setCameraOff: jest.fn(),
  },
  device: 'a'.repeat(32),
  now: () => NOW,
  notifyIncoming: jest.fn(),
})

const ringFromPeer = (overrides: Partial<ChannelMessage> = {}): ChannelMessage => {
  const signal: CallSignal = {
    v: CALL_SIGNAL_VERSION,
    kind: 'ring',
    callId: 'c'.repeat(32),
    from: 'b'.repeat(32),
    video: true,
  }
  return {
    id: `${PEER}:1`,
    type: MessageType.RoostCall,
    message: encodeCallSignal(signal),
    // Message times are seconds.
    createdAt: NOW / 1000 - 2,
    channelId: DM,
    userId: PEER,
    verified: true,
    ...overrides,
  } as ChannelMessage
}

const incoming = (message: ChannelMessage) => messages.actions.addMessages({ messages: [message], isVerified: true })

describe('calls saga', () => {
  it('places a call: rings the peer in the DM and opens the microphone and camera', async () => {
    const d = deps()
    const result = await expectSaga(handleCallEvent, d, {
      type: 'place',
      callId: 'd'.repeat(32),
      channelId: DM,
      peerUserId: PEER,
      video: true,
    })
      .provide(stateManager)
      .withReducer(reducer, stateWith())
      .run()

    expect(result.storeState[StoreKeys.RoostCall].call).toMatchObject({ phase: 'outgoing', peerUserId: PEER })
    const sent = result.effects.put.map(e => e.payload.action).find(a => a.type === messages.actions.sendMessage.type)
    expect(sent.payload).toMatchObject({ type: MessageType.RoostCall, channelId: DM })
    expect(JSON.parse(sent.payload.message)).toMatchObject({ kind: 'ring', video: true, from: d.device })
    expect(d.media.startMedia).toHaveBeenCalledWith(true)
  })

  it('refuses to place a call with no relay, and sends nothing', async () => {
    const d = deps()
    const result = await expectSaga(handleCallEvent, d, {
      type: 'place',
      callId: 'd'.repeat(32),
      channelId: DM,
      peerUserId: PEER,
      video: false,
    })
      .provide(stateManager)
      .withReducer(reducer, stateWith({ urls: '', sharedSecret: '' }))
      .not.put.like({ action: { type: messages.actions.sendMessage.type } })
      .run()

    expect(result.storeState[StoreKeys.RoostCall].call).toMatchObject({ phase: 'ended', endReason: 'no-relay' })
    expect(d.media.startMedia).not.toHaveBeenCalled()
  })

  it('rings on a verified signal from the peer in a one-to-one DM', async () => {
    const d = deps()
    const result = await expectSaga(incomingSignalsSaga, d, incoming(ringFromPeer()))
      .provide(stateManager)
      .withReducer(reducer, stateWith())
      .run()
    expect(result.storeState[StoreKeys.RoostCall].call).toMatchObject({
      phase: 'incoming',
      peerUserId: PEER,
      video: true,
      channelId: DM,
    })
    expect(d.notifyIncoming).toHaveBeenCalledWith('Someone', true)
  })

  it.each([
    ['an unverified signal', { verified: false }],
    ['a signal in a group DM', { channelId: GROUP_DM }],
    ['a signal in a channel', { channelId: 'general' }],
    ['an old signal replayed from history', { createdAt: NOW / 1000 - 3600 }],
    ['a malformed signal', { message: '{"v":1,"kind":"ring"}' }],
    ['an ordinary message', { type: MessageType.Basic }],
  ])('ignores %s', async (_name, overrides) => {
    const d = deps()
    const result = await expectSaga(
      incomingSignalsSaga,
      d,
      incoming(ringFromPeer(overrides as Partial<ChannelMessage>))
    )
      .provide(stateManager)
      .withReducer(reducer, stateWith())
      .run()
    expect(result.storeState[StoreKeys.RoostCall].call.phase).toBe('idle')
    expect(d.notifyIncoming).not.toHaveBeenCalled()
  })

  it('ignores signals this device sent itself', async () => {
    const d = deps()
    const result = await expectSaga(
      incomingSignalsSaga,
      d,
      messages.actions.addMessages({ messages: [ringFromPeer()], isVerified: true, isLocal: true })
    )
      .provide(stateManager)
      .withReducer(reducer, stateWith())
      .run()
    expect(result.storeState[StoreKeys.RoostCall].call.phase).toBe('idle')
  })

  it('accepting builds a relay-only peer connection and tells the caller', async () => {
    const d = deps()
    const ringing: CallState = {
      phase: 'incoming',
      callId: 'c'.repeat(32),
      channelId: DM,
      peerUserId: PEER,
      peerDevice: 'b'.repeat(32),
      role: 'callee',
      video: false,
      since: NOW,
    }
    const result = await expectSaga(handleCallEvent, d, { type: 'accept' })
      .provide(stateManager)
      .withReducer(reducer, stateWith(RELAY, ringing))
      .run()

    expect(result.storeState[StoreKeys.RoostCall].call.phase).toBe('connecting')
    expect(d.media.startMedia).toHaveBeenCalledWith(false)
    expect(d.media.startPeer).toHaveBeenCalledWith('callee', expect.any(Promise))
    const configuration: RTCConfiguration = await d.media.startPeer.mock.calls[0][1]
    expect(configuration.iceTransportPolicy).toBe('relay')
    const sent = result.effects.put.map(e => e.payload.action).find(a => a.type === messages.actions.sendMessage.type)
    expect(JSON.parse(sent.payload.message)).toMatchObject({ kind: 'accept', to: 'b'.repeat(32) })
  })

  it('hanging up tears the call down and tells the peer', async () => {
    const d = deps()
    const active: CallState = {
      phase: 'active',
      callId: 'c'.repeat(32),
      channelId: DM,
      peerUserId: PEER,
      peerDevice: 'b'.repeat(32),
      role: 'caller',
      video: true,
      since: NOW,
      connectedAt: NOW,
    }
    const result = await expectSaga(handleCallEvent, d, { type: 'hangup' })
      .provide(stateManager)
      .withReducer(reducer, stateWith(RELAY, active))
      .run({ silenceTimeout: true, timeout: 50 })
    expect(result.storeState[StoreKeys.RoostCall].call).toMatchObject({ phase: 'ended', endReason: 'hung-up' })
    expect(d.media.close).toHaveBeenCalled()
    const sent = result.effects.put.map(e => e.payload.action).find(a => a.type === messages.actions.sendMessage.type)
    expect(JSON.parse(sent.payload.message)).toMatchObject({ kind: 'hangup', to: 'b'.repeat(32) })
  })

  it('clears muted and camera-off when a call ends', () => {
    let state = callReducer(undefined, callActions.setMuted(true))
    state = callReducer(state, callActions.setCameraOff(true))
    state = callReducer(state, callActions.setCall({ phase: 'ended', endReason: 'hung-up' }))
    expect(state).toMatchObject({ muted: false, cameraOff: false })
  })
})

describe('relayConfigurationFor', () => {
  it('mints expiring credentials and keeps the connection relay-only', async () => {
    const configuration = await relayConfigurationFor(RELAY, NOW)
    expect(configuration.iceTransportPolicy).toBe('relay')
    const [server] = configuration.iceServers!
    expect(server.urls).toEqual(['turns:relay.example.org:5349'])
    const [expiry, label] = (server.username as string).split(':')
    expect(Number(expiry)).toBeGreaterThan(NOW / 1000)
    // A random label, not the Roost user's id.
    expect(label).toMatch(/^[0-9a-f]{16}$/)
    expect(server.credential).not.toBe(RELAY.sharedSecret)
  })

  it('refuses settings with no relay', async () => {
    await expect(relayConfigurationFor({ urls: '', sharedSecret: '' }, NOW)).rejects.toThrow()
  })
})

// Keeps randomCallId honest in this environment: the saga relies on it for call ids and labels.
it('makes random 128-bit ids', () => {
  expect(randomCallId()).toMatch(/^[0-9a-f]{32}$/)
  expect(randomCallId()).not.toBe(randomCallId())
})
