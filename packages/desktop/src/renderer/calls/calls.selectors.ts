import { createSelector } from 'reselect'
import { isRelayConfigured, relaySettingsProblem } from '@quiet/common'
import { StoreKeys } from '../store/store.keys'
import { type StoreState } from '../sagas/store.types'

const relayState = (state: StoreState) => state[StoreKeys.RoostRelay]
const callViewState = (state: StoreState) => state[StoreKeys.RoostCall]

export const callSelectors = {
  relaySettings: relayState,
  relayConfigured: createSelector(relayState, relay => isRelayConfigured(relay)),
  relayProblem: createSelector(relayState, relay => relaySettingsProblem(relay)),
  call: createSelector(callViewState, view => view.call),
  muted: createSelector(callViewState, view => view.muted),
  cameraOff: createSelector(callViewState, view => view.cameraOff),
}
