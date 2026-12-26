import { createSlice, type PayloadAction } from '@reduxjs/toolkit'
import { IDLE_CALL, type CallState, type RelaySettings } from '@quiet/common'
import { StoreKeys } from '../store/store.keys'

/**
 * The relay (TURN server) calls go through. Entered by the user from what the relay's operator
 * gave them; stored with the rest of the app's persisted state on this device.
 */
export const initialRelayState: RelaySettings = { urls: '', sharedSecret: '' }

export const relaySlice = createSlice({
  initialState: initialRelayState,
  name: StoreKeys.RoostRelay,
  reducers: {
    setRelaySettings: (_state, action: PayloadAction<RelaySettings>) => ({
      urls: action.payload.urls.trim(),
      sharedSecret: action.payload.sharedSecret.trim(),
    }),
  },
})

export interface CallViewState {
  call: CallState
  /** This device's own controls, for the call in progress. */
  muted: boolean
  cameraOff: boolean
}

export const initialCallViewState: CallViewState = { call: IDLE_CALL, muted: false, cameraOff: false }

export interface PlaceCallPayload {
  channelId: string
  peerUserId: string
  video: boolean
}

export const callSlice = createSlice({
  initialState: initialCallViewState,
  name: StoreKeys.RoostCall,
  reducers: {
    // Requests from the UI. The calls saga decides what each one does.
    placeCall: (state, _action: PayloadAction<PlaceCallPayload>) => state,
    acceptCall: state => state,
    declineCall: state => state,
    hangUp: state => state,
    dismissCall: state => state,
    setMuted: (state, action: PayloadAction<boolean>) => {
      state.muted = action.payload
    },
    setCameraOff: (state, action: PayloadAction<boolean>) => {
      state.cameraOff = action.payload
    },
    // Written only by the calls saga.
    setCall: (state, action: PayloadAction<CallState>) => {
      state.call = action.payload
      if (action.payload.phase === 'idle' || action.payload.phase === 'ended') {
        state.muted = false
        state.cameraOff = false
      }
    },
  },
})

export const relayActions = relaySlice.actions
export const relayReducer = relaySlice.reducer
export const callActions = callSlice.actions
export const callReducer = callSlice.reducer
