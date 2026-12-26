import React from 'react'
import { ComponentMeta, ComponentStory } from '@storybook/react'

import { withTheme } from '../../storybook/decorators'
import { UserProfileMenuProfileView } from '../ContextMenu/menus/UserProfileContextMenu.container'
import { NidoLinkSectionView, type NidoLinkSectionViewProps } from './NidoLinkSection.view'

const ACCOUNT = 'CA5XA53MUPHG44ABIGU5F6RG6Y3RCWYO4H6WZHXKMRM7ZL7IGF6LIXCY'
const EXPIRES = new Date('2027-03-26T12:00:00Z')
const noop = () => {}

const Template: ComponentStory<typeof NidoLinkSectionView> = args => (
  <UserProfileMenuProfileView
    username={args.isMyProfile ? 'me' : 'alice'}
    userId='user'
    contextMenu={{ visible: true, handleOpen: noop, handleClose: noop }}
    setRoute={noop}
    isMyProfile={args.isMyProfile}
    handleMessage={noop}
    nidoLinkSlot={<NidoLinkSectionView {...args} />}
  />
)

const base: Partial<NidoLinkSectionViewProps> = {
  onStart: noop,
  onSign: noop,
  onCancel: noop,
  onShare: noop,
  onRemove: noop,
}

export const MemberVerified = Template.bind({})
MemberVerified.args = { ...base, isMyProfile: false, link: { account: ACCOUNT, state: 'verified', expiresAt: EXPIRES } }

export const MemberExpired = Template.bind({})
MemberExpired.args = {
  ...base,
  isMyProfile: false,
  link: { account: ACCOUNT, state: 'expired', reason: 'The link has expired. The member can link the account again.' },
}

export const MemberNoLongerValid = Template.bind({})
MemberNoLongerValid.args = {
  ...base,
  isMyProfile: false,
  link: {
    account: ACCOUNT,
    state: 'no-longer-valid',
    reason: 'The passkey that signed is no longer a signer of the account',
  },
}

export const MineNotLinked = Template.bind({})
MineNotLinked.args = { ...base, isMyProfile: true, link: null }

export const MineEnteringAccount = Template.bind({})
MineEnteringAccount.args = { ...base, isMyProfile: true, link: null, flow: { step: 'entering' } }

export const MineWaitingForNido = Template.bind({})
MineWaitingForNido.args = { ...base, isMyProfile: true, link: null, flow: { step: 'signing', account: ACCOUNT } }

export const MineReadyToShare = Template.bind({})
MineReadyToShare.args = {
  ...base,
  isMyProfile: true,
  link: null,
  flow: { step: 'review', link: { account: ACCOUNT, state: 'verified', expiresAt: EXPIRES } },
}

export const MineLinked = Template.bind({})
MineLinked.args = { ...base, isMyProfile: true, link: { account: ACCOUNT, state: 'verified', expiresAt: EXPIRES } }

const component: ComponentMeta<typeof NidoLinkSectionView> = {
  title: 'Components/NidoLinkSection',
  decorators: [withTheme],
  component: NidoLinkSectionView,
}

export default component
