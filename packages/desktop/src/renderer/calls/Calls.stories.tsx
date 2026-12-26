import React from 'react'
import { type ComponentMeta } from '@storybook/react'
import { ChannelType, type UserProfile } from '@quiet/types'
import { type CallState } from '@quiet/common'
import { withTheme } from '../storybook/decorators'
import ChannelHeaderComponent from '../components/widgets/channels/ChannelHeader'
import SettingsComponent from '../components/Settings/SettingsComponent'
import { useModal } from '../containers/hooks'
import { CallButtonsComponent } from './CallButtons'
import { CallPanelComponent, type CallPanelComponentProps } from './CallPanel.component'
import { RelaySettingsComponent } from './RelaySettings'

const noop = () => {}

const me = { userId: 'me', nickname: 'holmes' } as UserProfile
const alice = { userId: 'alice', nickname: 'alice' } as UserProfile

const DmHeader: React.FC<{ actions?: React.ReactNode }> = ({ actions }) => (
  <div style={{ width: 900, border: '1px solid #eee' }}>
    <ChannelHeaderComponent
      channelName='alice'
      channelType={ChannelType.DM}
      me={me}
      members={[me, alice]}
      isPublic={false}
      enableContextMenu
      openContextMenu={noop}
      dmConnected
      actions={actions}
    />
  </div>
)

export const DirectMessageHeader = () => <DmHeader />

export const DirectMessageHeaderWithCallButtons = () => (
  <DmHeader actions={<CallButtonsComponent peerName='alice' relayProblem={null} busy={false} onCall={noop} />} />
)

const call = (over: Partial<CallState>): CallState => ({
  phase: 'idle',
  callId: 'c'.repeat(32),
  channelId: 'dm_alice',
  peerUserId: 'alice',
  peerDevice: 'b'.repeat(32),
  video: true,
  ...over,
})

const panel = (over: Partial<CallPanelComponentProps>): CallPanelComponentProps => ({
  call: call({}),
  peerName: 'alice',
  relayProblem: null,
  muted: false,
  cameraOff: false,
  local: null,
  remote: null,
  onAccept: noop,
  onDecline: noop,
  onHangUp: noop,
  onDismiss: noop,
  onToggleMute: noop,
  onToggleCamera: noop,
  ...over,
})

export const IncomingVideoCall = () => <CallPanelComponent {...panel({ call: call({ phase: 'incoming' }) })} />
export const IncomingCallWithoutRelay = () => (
  <CallPanelComponent {...panel({ call: call({ phase: 'incoming', video: false }), relayProblem: 'missing-url' })} />
)
export const RingingOut = () => <CallPanelComponent {...panel({ call: call({ phase: 'outgoing', video: false }) })} />
export const ConnectingVideoCall = () => <CallPanelComponent {...panel({ call: call({ phase: 'connecting' }) })} />
export const InVoiceCallMuted = () => (
  <CallPanelComponent
    {...panel({ call: call({ phase: 'active', video: false, connectedAt: Date.now() - 83_000 }), muted: true })}
  />
)
export const CallRefusedWithoutRelay = () => (
  <CallPanelComponent {...panel({ call: call({ phase: 'ended', endReason: 'no-relay' }) })} />
)

const Panel: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ width: 375, padding: 16 }}>{children}</div>
)

export const RelaySettingsEmpty = () => (
  <Panel>
    <RelaySettingsComponent saved={{ urls: '', sharedSecret: '' }} onSave={noop} />
  </Panel>
)

export const RelaySettingsSaved = () => (
  <Panel>
    <RelaySettingsComponent
      saved={{ urls: 'turns:relay.example.org:5349', sharedSecret: 'example-secret' }}
      onSave={noop}
    />
  </Panel>
)

const closedModal = { open: false, handleOpen: noop, handleClose: noop } as unknown as ReturnType<typeof useModal>

export const SettingsMenu = () => (
  <SettingsComponent open handleClose={noop} tabs={{}} leaveCommunityModal={closedModal} />
)

const meta: ComponentMeta<typeof CallPanelComponent> = {
  title: 'Roost/Calls',
  decorators: [withTheme],
  component: CallPanelComponent,
}

export default meta
