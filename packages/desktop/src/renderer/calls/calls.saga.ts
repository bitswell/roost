/**
 * Runs Roost's one-to-one calls in the renderer.
 *
 * Every decision is made by `reduceCall` in `@quiet/common`. This saga only feeds it events (what
 * the user did, call signals that arrived in a DM, what WebRTC reported, a clock tick), stores the
 * resulting state for the UI, and carries out the effects: sending a signal as a DM, or telling
 * `callMedia` to open the microphone, build the relay-only peer connection, apply what the other
 * side sent, or tear everything down.
 */
import { type PayloadAction } from '@reduxjs/toolkit'
import { eventChannel, type EventChannel } from 'redux-saga'
import { all, call, delay, fork, put, select, takeEvery } from 'typed-redux-saga'
import {
  buildRelayOnlyRtcConfiguration,
  deriveTurnCredentials,
  encodeCallSignal,
  isCallInProgress,
  isRoostCallMessage,
  parseCallSignal,
  randomCallId,
  reduceCall,
  type CallContext,
  type CallEffect,
  type CallEvent,
  type CallState,
  type RelaySettings,
} from '@quiet/common'
import { identity, messages, publicChannels, users } from '@quiet/state-manager'
import { ChannelType, MessageType, type ConsumedChannelMessage, type MessagesLoadedPayload } from '@quiet/types'
import { createLogger } from '../logger'
import { callMedia, type CallMedia, type CallMediaEvent } from './callMedia'
import { callActions, type PlaceCallPayload } from './calls.slice'
import { callSelectors } from './calls.selectors'

const logger = createLogger('calls:saga')

let deviceId: string | undefined

/**
 * This app launch's device session id. A user's other devices see the same DMs, so every signal
 * says which device sent it, and once a device answers, which device it is meant for.
 */
export const callDeviceId = (): string => (deviceId ??= randomCallId())

/** How long an ended call's notice stays up before it clears itself. */
export const ENDED_NOTICE_MS = 8_000

/** What the saga reaches outside Redux. Replaced in tests. */
export interface CallDeps {
  media: Pick<
    CallMedia,
    | 'setEmitter'
    | 'startMedia'
    | 'startPeer'
    | 'setRemoteDescription'
    | 'addRemoteCandidates'
    | 'close'
    | 'setMuted'
    | 'setCameraOff'
  >
  device: string
  now: () => number
  /** Alerts the user to a ringing call while the window is in the background. */
  notifyIncoming: (callerName: string, video: boolean) => void
}

const notifyIncomingWhenHidden = (callerName: string, video: boolean): void => {
  try {
    if (document.hasFocus()) return
    // eslint-disable-next-line no-new
    new Notification(`Incoming ${video ? 'video' : 'voice'} call`, { body: `${callerName} is calling`, silent: false })
  } catch (error) {
    logger.warn('Could not show the incoming call notification', error)
  }
}

export const defaultCallDeps: CallDeps = {
  media: callMedia,
  get device() {
    return callDeviceId()
  },
  now: () => Date.now(),
  notifyIncoming: notifyIncomingWhenHidden,
}

/**
 * The relay configuration for one call. Credentials are minted here, from the shared secret in
 * settings, with a random label so the relay's logs do not name the Roost user.
 */
export const relayConfigurationFor = async (relay: RelaySettings, nowMs: number): Promise<RTCConfiguration> => {
  const credentials = await deriveTurnCredentials({
    sharedSecret: relay.sharedSecret,
    label: randomCallId().slice(0, 16),
    nowMs,
  })
  return buildRelayOnlyRtcConfiguration(relay, credentials)
}

/** A one-to-one DM that both `me` and `peer` are in. Signals from anywhere else are ignored. */
export function* isOneToOneDm(channelId: string, me: string, peer: string): Generator<unknown, boolean> {
  if (!channelId.startsWith('dm_')) return false
  const channels = yield* select(publicChannels.selectors.publicChannels)
  const channel = channels.find(c => c.id === channelId)
  if (!channel || channel.type !== ChannelType.DM) return false
  const memberIds = new Set(channel.memberIds ?? [])
  // A user's own devices share one id, so a 1:1 DM between me and someone else has two ids.
  return memberIds.size === 2 && memberIds.has(me) && (peer === me || memberIds.has(peer))
}

function* runEffect(deps: CallDeps, effect: CallEffect): Generator {
  switch (effect.type) {
    case 'send':
      yield* put(
        messages.actions.sendMessage({
          type: MessageType.RoostCall,
          message: encodeCallSignal(effect.signal),
          channelId: effect.channelId,
        })
      )
      break
    case 'start-media':
      deps.media.startMedia(effect.video)
      break
    case 'start-peer': {
      const relay = yield* select(callSelectors.relaySettings)
      deps.media.startPeer(effect.role, relayConfigurationFor(relay, deps.now()))
      break
    }
    case 'remote-description':
      void deps.media.setRemoteDescription(effect.kind, effect.sdp)
      break
    case 'remote-candidates':
      void deps.media.addRemoteCandidates(effect.candidates)
      break
    case 'teardown':
      deps.media.close()
      break
  }
}

/** Runs one event through the state machine, stores the new state and carries out its effects. */
export function* handleCallEvent(deps: CallDeps, event: CallEvent): Generator {
  const me = yield* select(identity.selectors.currentIdentity)
  if (!me?.userId) return
  const state: CallState = yield* select(callSelectors.call)
  const ctx: CallContext = {
    userId: me.userId,
    device: deps.device,
    relayConfigured: yield* select(callSelectors.relayConfigured),
    now: deps.now(),
  }
  const { state: next, effects } = reduceCall(state, event, ctx)
  if (next !== state) yield* put(callActions.setCall(next))
  for (const effect of effects) yield* call(runEffect, deps, effect)

  if (next.phase === 'incoming' && state.phase !== 'incoming' && next.peerUserId) {
    const caller = yield* select(users.selectors.getUserProfileById(next.peerUserId))
    deps.notifyIncoming(caller?.nickname ?? 'Someone', next.video === true)
  }
  if (next.phase === 'ended' && state.phase !== 'ended') {
    yield* fork(clearEndedNotice, deps, next.callId)
  }
}

function* clearEndedNotice(deps: CallDeps, callId: string | undefined): Generator {
  yield* delay(ENDED_NOTICE_MS)
  const current: CallState = yield* select(callSelectors.call)
  if (current.phase === 'ended' && current.callId === callId) yield* call(handleCallEvent, deps, { type: 'dismiss' })
}

/** Call signals inside a batch of messages that arrived from other devices. */
export function* incomingSignalsSaga(deps: CallDeps, action: PayloadAction<MessagesLoadedPayload>): Generator {
  // Our own sends are echoed back locally; the machine ignores them by device id anyway.
  if (action.payload.isLocal) return
  const me = yield* select(identity.selectors.currentIdentity)
  if (!me?.userId) return
  for (const message of action.payload.messages) {
    if (!isRoostCallMessage(message) || !message.userId) continue
    // Only signals whose signature the backend checked, so nobody can ring as someone else.
    if ((message as ConsumedChannelMessage).verified !== true) continue
    if (!(yield* call(isOneToOneDm, message.channelId, me.userId, message.userId))) continue
    const signal = parseCallSignal(message.message)
    if (!signal) {
      logger.warn('Ignoring a malformed call signal', message.id)
      continue
    }
    yield* call(handleCallEvent, deps, {
      type: 'signal',
      signal,
      senderUserId: message.userId,
      channelId: message.channelId,
      // Message times are in seconds; the machine works in milliseconds.
      sentAt: message.createdAt * 1000,
    })
  }
}

/** Drives the machine's timeouts (ringing too long, setup taking too long). */
function* tickSaga(deps: CallDeps): Generator {
  while (true) {
    yield* delay(1000)
    const state: CallState = yield* select(callSelectors.call)
    if (isCallInProgress(state)) yield* call(handleCallEvent, deps, { type: 'tick' })
  }
}

const mediaEvents = (media: CallDeps['media']): EventChannel<CallMediaEvent> =>
  eventChannel<CallMediaEvent>(emit => {
    media.setEmitter(emit)
    return () => media.setEmitter(() => {})
  })

export function* callsSaga(deps: CallDeps = defaultCallDeps): Generator {
  logger.info('Calls ready on this device')
  const fromMedia = yield* call(mediaEvents, deps.media)
  yield* all([
    takeEvery(fromMedia, function* (event: CallMediaEvent) {
      yield* call(handleCallEvent, deps, event)
    }),
    takeEvery(callActions.placeCall.type, function* (action: PayloadAction<PlaceCallPayload>) {
      yield* call(handleCallEvent, deps, { type: 'place', callId: randomCallId(), ...action.payload })
    }),
    takeEvery(callActions.acceptCall.type, function* () {
      yield* call(handleCallEvent, deps, { type: 'accept' })
    }),
    takeEvery(callActions.declineCall.type, function* () {
      yield* call(handleCallEvent, deps, { type: 'decline' })
    }),
    takeEvery(callActions.hangUp.type, function* () {
      yield* call(handleCallEvent, deps, { type: 'hangup' })
    }),
    takeEvery(callActions.dismissCall.type, function* () {
      yield* call(handleCallEvent, deps, { type: 'dismiss' })
    }),
    takeEvery(callActions.setMuted.type, (action: PayloadAction<boolean>) => deps.media.setMuted(action.payload)),
    takeEvery(callActions.setCameraOff.type, (action: PayloadAction<boolean>) =>
      deps.media.setCameraOff(action.payload)
    ),
    takeEvery(messages.actions.addMessages.type, incomingSignalsSaga, deps),
    fork(tickSaga, deps),
  ])
}
