/**
 * Roost: the voice and video call buttons in a one-to-one DM's header.
 */
import React, { useCallback } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import IconButton from '@mui/material/IconButton'
import Tooltip from '@mui/material/Tooltip'
import CallIcon from '@mui/icons-material/Call'
import VideocamIcon from '@mui/icons-material/Videocam'
import { isCallInProgress, relaySettingsProblemText, type RelaySettingsProblem } from '@quiet/common'
import { callActions } from './calls.slice'
import { callSelectors } from './calls.selectors'

export interface CallButtonsComponentProps {
  peerName: string
  /** Why calls cannot be placed now, shown on hover. Null when they can. */
  relayProblem: RelaySettingsProblem | null
  busy: boolean
  onCall: (video: boolean) => void
}

/**
 * The buttons stay clickable with no relay: clicking says, in the call panel, why the call cannot
 * be placed. The hover text says it too.
 */
export const CallButtonsComponent: React.FC<CallButtonsComponentProps> = ({ peerName, relayProblem, busy, onCall }) => {
  const hint = (kind: string) =>
    relayProblem ? relaySettingsProblemText[relayProblem] : busy ? 'You are already on a call' : `${kind} ${peerName}`
  return (
    <>
      <Tooltip title={hint('Voice call')}>
        <span>
          <IconButton
            aria-label={`Voice call ${peerName}`}
            disabled={busy}
            onClick={() => onCall(false)}
            data-testid='roost-call-voice'
            size='large'
          >
            <CallIcon />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title={hint('Video call')}>
        <span>
          <IconButton
            aria-label={`Video call ${peerName}`}
            disabled={busy}
            onClick={() => onCall(true)}
            data-testid='roost-call-video'
            size='large'
          >
            <VideocamIcon />
          </IconButton>
        </span>
      </Tooltip>
    </>
  )
}

export interface CallButtonsProps {
  channelId: string
  peerUserId: string
  peerName: string
}

export const CallButtons: React.FC<CallButtonsProps> = ({ channelId, peerUserId, peerName }) => {
  const dispatch = useDispatch()
  const relayProblem = useSelector(callSelectors.relayProblem)
  const call = useSelector(callSelectors.call)
  const onCall = useCallback(
    (video: boolean) => dispatch(callActions.placeCall({ channelId, peerUserId, video })),
    [dispatch, channelId, peerUserId]
  )
  return (
    <CallButtonsComponent
      peerName={peerName}
      relayProblem={relayProblem}
      busy={isCallInProgress(call)}
      onCall={onCall}
    />
  )
}

export default CallButtons
