/**
 * Roost: the call panel. One floating card that shows whatever call this device is in: ringing
 * out, ringing in (accept or decline), connecting, in the call (mute, camera off, hang up), or why
 * a call ended. Pure: the container (`CallPanel.tsx`) supplies the state and the streams.
 */
import React, { useEffect, useState } from 'react'
import { styled } from '@mui/material/styles'
import Typography from '@mui/material/Typography'
import IconButton from '@mui/material/IconButton'
import Tooltip from '@mui/material/Tooltip'
import CallIcon from '@mui/icons-material/Call'
import CallEndIcon from '@mui/icons-material/CallEnd'
import CloseIcon from '@mui/icons-material/Close'
import MicIcon from '@mui/icons-material/Mic'
import MicOffIcon from '@mui/icons-material/MicOff'
import VideocamIcon from '@mui/icons-material/Videocam'
import VideocamOffIcon from '@mui/icons-material/VideocamOff'
import { callEndReasonText, relaySettingsProblemText, type CallState, type RelaySettingsProblem } from '@quiet/common'

const ACCEPT_GREEN = '#2E7D32'
const HANG_UP_RED = '#D32F2F'

const Card = styled('div')(({ theme }) => ({
  position: 'fixed',
  right: 24,
  bottom: 24,
  width: 360,
  zIndex: 1500,
  borderRadius: 12,
  overflow: 'hidden',
  backgroundColor: theme.palette.background.default,
  color: theme.palette.text.primary,
  boxShadow: theme.shadows[8],
  border: `1px solid ${theme.palette.colors.border01}`,
  '&[data-wide="true"]': { width: 480 },
}))

const Body = styled('div')({ padding: '16px 16px 12px' })

const Stage = styled('div')({
  position: 'relative',
  width: '100%',
  aspectRatio: '16 / 9',
  backgroundColor: '#111',
})

const RemoteVideo = styled('video')({ width: '100%', height: '100%', objectFit: 'cover', display: 'block' })

const LocalVideo = styled('video')({
  position: 'absolute',
  right: 8,
  bottom: 8,
  width: '28%',
  aspectRatio: '16 / 9',
  objectFit: 'cover',
  borderRadius: 6,
  border: '1px solid rgba(255,255,255,0.6)',
  backgroundColor: '#222',
  transform: 'scaleX(-1)',
})

const StageNote = styled(Typography)({
  position: 'absolute',
  inset: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  color: '#ddd',
})

const Controls = styled('div')({
  display: 'flex',
  justifyContent: 'center',
  gap: 16,
  padding: '4px 16px 16px',
})

const RoundButton = styled(IconButton, { shouldForwardProp: prop => prop !== 'tone' && prop !== 'active' })<{
  tone?: 'accept' | 'hangup' | 'toggle'
  active?: boolean
}>(({ theme, tone, active }) => ({
  width: 48,
  height: 48,
  color: tone === 'toggle' && !active ? theme.palette.text.primary : '#fff',
  backgroundColor:
    tone === 'accept'
      ? ACCEPT_GREEN
      : tone === 'hangup'
        ? HANG_UP_RED
        : active
          ? theme.palette.colors.gray70
          : theme.palette.colors.gray,
  '&:hover': {
    backgroundColor:
      tone === 'accept'
        ? '#1B5E20'
        : tone === 'hangup'
          ? '#B71C1C'
          : active
            ? theme.palette.colors.ink
            : theme.palette.colors.border03,
  },
}))

/**
 * A ref that binds a stream to a media element (React cannot set `srcObject` as an attribute). A
 * callback ref, so an element that remounts, such as the preview after the camera comes back on,
 * gets the stream again.
 */
const bindStream =
  (stream: MediaStream | null) =>
  (element: HTMLMediaElement | null): void => {
    if (element && element.srcObject !== stream) element.srcObject = stream
  }

const formatDuration = (ms: number): string => {
  const total = Math.max(0, Math.floor(ms / 1000))
  const s = total % 60
  const m = Math.floor(total / 60) % 60
  const h = Math.floor(total / 3600)
  const mmss = `${String(m).padStart(h > 0 ? 2 : 1, '0')}:${String(s).padStart(2, '0')}`
  return h > 0 ? `${h}:${mmss}` : mmss
}

const useNow = (running: boolean) => {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])
  return now
}

export interface CallPanelComponentProps {
  call: CallState
  peerName: string
  relayProblem: RelaySettingsProblem | null
  muted: boolean
  cameraOff: boolean
  local: MediaStream | null
  remote: MediaStream | null
  onAccept: () => void
  onDecline: () => void
  onHangUp: () => void
  onDismiss: () => void
  onToggleMute: () => void
  onToggleCamera: () => void
}

export const CallPanelComponent: React.FC<CallPanelComponentProps> = ({
  call,
  peerName,
  relayProblem,
  muted,
  cameraOff,
  local,
  remote,
  onAccept,
  onDecline,
  onHangUp,
  onDismiss,
  onToggleMute,
  onToggleCamera,
}) => {
  const now = useNow(call.phase === 'active')

  if (call.phase === 'idle') return null
  const kind = call.video ? 'Video call' : 'Voice call'

  if (call.phase === 'ended') {
    return (
      <Card role='status' aria-live='polite' data-testid='roost-call-ended'>
        <Body style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
          <div style={{ flex: 1 }}>
            <Typography variant='subtitle1' style={{ fontWeight: 500 }}>
              {peerName}
            </Typography>
            <Typography variant='body2' data-testid='roost-call-end-reason'>
              {call.endReason ? callEndReasonText[call.endReason] : 'Call ended'}
            </Typography>
          </div>
          <IconButton aria-label='Close' size='small' onClick={onDismiss} data-testid='roost-call-dismiss'>
            <CloseIcon fontSize='small' />
          </IconButton>
        </Body>
      </Card>
    )
  }

  if (call.phase === 'incoming') {
    return (
      <Card
        role='alertdialog'
        aria-label={`Incoming ${kind.toLowerCase()} from ${peerName}`}
        data-testid='roost-call-incoming'
      >
        <Body>
          <Typography variant='caption' color='textSecondary'>
            Incoming {kind.toLowerCase()}
          </Typography>
          <Typography variant='h5' style={{ fontWeight: 500 }}>
            {peerName}
          </Typography>
          {relayProblem && (
            <Typography variant='body2' color='error' style={{ marginTop: 8 }} data-testid='roost-call-relay-problem'>
              {relaySettingsProblemText[relayProblem]}
            </Typography>
          )}
        </Body>
        <Controls>
          <Tooltip title='Decline'>
            <RoundButton tone='hangup' aria-label='Decline' onClick={onDecline} data-testid='roost-call-decline'>
              <CallEndIcon />
            </RoundButton>
          </Tooltip>
          <Tooltip title={relayProblem ? 'Calls need a relay' : 'Accept'}>
            <span>
              <RoundButton
                tone='accept'
                aria-label='Accept'
                onClick={onAccept}
                disabled={relayProblem != null}
                style={relayProblem ? { opacity: 0.4 } : undefined}
                data-testid='roost-call-accept'
              >
                <CallIcon />
              </RoundButton>
            </span>
          </Tooltip>
        </Controls>
      </Card>
    )
  }

  // outgoing, connecting, active
  const status =
    call.phase === 'outgoing'
      ? 'Ringing…'
      : call.phase === 'connecting'
        ? 'Connecting through the relay…'
        : formatDuration(now - (call.connectedAt ?? now))
  const showStage = call.video === true

  return (
    <Card data-wide={showStage} role='region' aria-label={`${kind} with ${peerName}`} data-testid='roost-call-active'>
      {showStage && (
        <Stage>
          {remote ? (
            <RemoteVideo ref={bindStream(remote)} autoPlay playsInline />
          ) : (
            <StageNote variant='h5'>{peerName}</StageNote>
          )}
          {local && !cameraOff && <LocalVideo ref={bindStream(local)} autoPlay playsInline muted />}
        </Stage>
      )}
      {!showStage && remote && <audio ref={bindStream(remote)} autoPlay />}
      <Body>
        <Typography variant='subtitle1' style={{ fontWeight: 500 }}>
          {peerName}
        </Typography>
        <Typography variant='body2' color='textSecondary' data-testid='roost-call-status'>
          {status}
        </Typography>
      </Body>
      <Controls>
        <Tooltip title={muted ? 'Unmute' : 'Mute'}>
          <RoundButton
            tone='toggle'
            active={muted}
            aria-label={muted ? 'Unmute' : 'Mute'}
            aria-pressed={muted}
            onClick={onToggleMute}
            data-testid='roost-call-mute'
          >
            {muted ? <MicOffIcon /> : <MicIcon />}
          </RoundButton>
        </Tooltip>
        {call.video && (
          <Tooltip title={cameraOff ? 'Turn camera on' : 'Turn camera off'}>
            <RoundButton
              tone='toggle'
              active={cameraOff}
              aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'}
              aria-pressed={cameraOff}
              onClick={onToggleCamera}
              data-testid='roost-call-camera'
            >
              {cameraOff ? <VideocamOffIcon /> : <VideocamIcon />}
            </RoundButton>
          </Tooltip>
        )}
        <Tooltip title='Hang up'>
          <RoundButton tone='hangup' aria-label='Hang up' onClick={onHangUp} data-testid='roost-call-hangup'>
            <CallEndIcon />
          </RoundButton>
        </Tooltip>
      </Controls>
    </Card>
  )
}

export default CallPanelComponent
