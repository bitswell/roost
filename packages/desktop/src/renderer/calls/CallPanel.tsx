import React, { useSyncExternalStore } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { users } from '@quiet/state-manager'
import { callMedia } from './callMedia'
import { callActions } from './calls.slice'
import { callSelectors } from './calls.selectors'
import { CallPanelComponent } from './CallPanel.component'

/** Roost: the call panel, wired to the store and to the call's media streams. */
export const CallPanel: React.FC = () => {
  const dispatch = useDispatch()
  const call = useSelector(callSelectors.call)
  const muted = useSelector(callSelectors.muted)
  const cameraOff = useSelector(callSelectors.cameraOff)
  const relayProblem = useSelector(callSelectors.relayProblem)
  const profiles = useSelector(users.selectors.userProfiles)
  const { local, remote } = useSyncExternalStore(callMedia.subscribe, callMedia.snapshot)

  if (call.phase === 'idle') return null
  const peerName = (call.peerUserId && profiles[call.peerUserId]?.nickname) || 'Unknown member'

  return (
    <CallPanelComponent
      call={call}
      peerName={peerName}
      relayProblem={relayProblem}
      muted={muted}
      cameraOff={cameraOff}
      local={local}
      remote={remote}
      onAccept={() => dispatch(callActions.acceptCall())}
      onDecline={() => dispatch(callActions.declineCall())}
      onHangUp={() => dispatch(callActions.hangUp())}
      onDismiss={() => dispatch(callActions.dismissCall())}
      onToggleMute={() => dispatch(callActions.setMuted(!muted))}
      onToggleCamera={() => dispatch(callActions.setCameraOff(!cameraOff))}
    />
  )
}

export default CallPanel
