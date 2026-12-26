import '@testing-library/jest-dom'
import React from 'react'
import { screen } from '@testing-library/dom'
import userEvent from '@testing-library/user-event'
import { type CallState } from '@quiet/common'
import { renderComponent } from '../testUtils/renderComponent'
import { CallPanelComponent, type CallPanelComponentProps } from './CallPanel.component'

const base: CallState = {
  callId: 'c'.repeat(32),
  channelId: 'dm_one',
  peerUserId: 'peer',
  peerDevice: 'b'.repeat(32),
  phase: 'idle',
  video: true,
}

const props = (call: Partial<CallState>, extra: Partial<CallPanelComponentProps> = {}): CallPanelComponentProps => ({
  call: { ...base, ...call },
  peerName: 'alice',
  relayProblem: null,
  muted: false,
  cameraOff: false,
  local: null,
  remote: null,
  onAccept: jest.fn(),
  onDecline: jest.fn(),
  onHangUp: jest.fn(),
  onDismiss: jest.fn(),
  onToggleMute: jest.fn(),
  onToggleCamera: jest.fn(),
  ...extra,
})

describe('CallPanelComponent', () => {
  it('draws nothing when there is no call', () => {
    const { container } = renderComponent(<CallPanelComponent {...props({ phase: 'idle' })} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('rings with accept and decline', async () => {
    const p = props({ phase: 'incoming', role: 'callee' })
    renderComponent(<CallPanelComponent {...p} />)
    expect(screen.getByText('Incoming video call')).toBeVisible()
    expect(screen.getByText('alice')).toBeVisible()
    await userEvent.click(screen.getByTestId('roost-call-accept'))
    await userEvent.click(screen.getByTestId('roost-call-decline'))
    expect(p.onAccept).toHaveBeenCalled()
    expect(p.onDecline).toHaveBeenCalled()
  })

  it('will not answer without a relay, and says why', () => {
    renderComponent(<CallPanelComponent {...props({ phase: 'incoming' }, { relayProblem: 'missing-url' })} />)
    expect(screen.getByTestId('roost-call-accept')).toBeDisabled()
    expect(screen.getByTestId('roost-call-relay-problem')).toHaveTextContent('No relay is set up')
  })

  it('offers mute, camera off and hang up in a video call', async () => {
    const p = props({ phase: 'active', connectedAt: Date.now() })
    renderComponent(<CallPanelComponent {...p} />)
    await userEvent.click(screen.getByTestId('roost-call-mute'))
    await userEvent.click(screen.getByTestId('roost-call-camera'))
    await userEvent.click(screen.getByTestId('roost-call-hangup'))
    expect(p.onToggleMute).toHaveBeenCalled()
    expect(p.onToggleCamera).toHaveBeenCalled()
    expect(p.onHangUp).toHaveBeenCalled()
    expect(screen.getByTestId('roost-call-status')).toHaveTextContent('0:00')
  })

  it('has no camera button on a voice call', () => {
    renderComponent(<CallPanelComponent {...props({ phase: 'connecting', video: false })} />)
    expect(screen.queryByTestId('roost-call-camera')).toBeNull()
    expect(screen.getByTestId('roost-call-status')).toHaveTextContent('Connecting through the relay')
  })

  it('shows the pressed state of mute', () => {
    renderComponent(<CallPanelComponent {...props({ phase: 'active' }, { muted: true })} />)
    expect(screen.getByTestId('roost-call-mute')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('Unmute')).toBeVisible()
  })

  it('says why a call ended', async () => {
    const p = props({ phase: 'ended', endReason: 'no-relay' })
    renderComponent(<CallPanelComponent {...p} />)
    expect(screen.getByTestId('roost-call-end-reason')).toHaveTextContent('Calls need a relay')
    await userEvent.click(screen.getByTestId('roost-call-dismiss'))
    expect(p.onDismiss).toHaveBeenCalled()
  })
})
