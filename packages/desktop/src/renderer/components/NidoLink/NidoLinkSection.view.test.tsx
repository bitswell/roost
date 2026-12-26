import React from 'react'
import { fireEvent, screen } from '@testing-library/react'
import '@testing-library/jest-dom'
import { renderComponent } from '../../testUtils/renderComponent'
import { NidoLinkSectionView, shortAccount } from './NidoLinkSection.view'

const ACCOUNT = 'CA5XA53MUPHG44ABIGU5F6RG6Y3RCWYO4H6WZHXKMRM7ZL7IGF6LIXCY'

describe('NidoLinkSectionView', () => {
  it('shows nothing on someone else’s profile without a link', () => {
    renderComponent(<NidoLinkSectionView link={null} isMyProfile={false} />)
    expect(screen.queryByTestId('nidoLinkSection')).toBeNull()
  })

  it('shows a verified link with its expiry', () => {
    renderComponent(
      <NidoLinkSectionView
        link={{ account: ACCOUNT, state: 'verified', expiresAt: new Date('2027-03-26T00:00:00Z') }}
        isMyProfile={false}
      />
    )
    expect(screen.getByTestId('nidoLinkAccount')).toHaveTextContent(shortAccount(ACCOUNT))
    expect(screen.getByTestId('nidoLinkState')).toHaveTextContent('Verified')
    expect(screen.getByText(/Valid until/)).toBeInTheDocument()
    expect(screen.queryByTestId('nidoLinkStart')).toBeNull()
  })

  it.each([
    ['expired', 'Expired'],
    ['no-longer-valid', 'No longer valid'],
    ['invalid', 'Not valid'],
  ] as const)('shows %s links with the reason', (state, label) => {
    renderComponent(
      <NidoLinkSectionView link={{ account: ACCOUNT, state, reason: 'Because.' }} isMyProfile={false} />
    )
    expect(screen.getByTestId('nidoLinkState')).toHaveTextContent(label)
    expect(screen.getByText('Because.')).toBeInTheDocument()
  })

  it('walks the member through linking on their own profile', () => {
    const onStart = jest.fn()
    const { rerender } = renderComponent(<NidoLinkSectionView link={null} isMyProfile onStart={onStart} />)
    fireEvent.click(screen.getByTestId('nidoLinkStart'))
    expect(onStart).toHaveBeenCalled()

    const onSign = jest.fn()
    rerender(<NidoLinkSectionView link={null} isMyProfile flow={{ step: 'entering' }} onSign={onSign} />)
    expect(screen.getByTestId('nidoLinkSign')).toBeDisabled()
    fireEvent.change(screen.getByTestId('nidoLinkAccountInput'), { target: { value: ` ${ACCOUNT} ` } })
    fireEvent.click(screen.getByTestId('nidoLinkSign'))
    expect(onSign).toHaveBeenCalledWith(ACCOUNT)

    const onShare = jest.fn()
    rerender(
      <NidoLinkSectionView
        link={null}
        isMyProfile
        flow={{ step: 'review', link: { account: ACCOUNT, state: 'verified' } }}
        onShare={onShare}
      />
    )
    fireEvent.click(screen.getByTestId('nidoLinkShare'))
    expect(onShare).toHaveBeenCalled()
  })

  it('will not share a link that failed its own check', () => {
    renderComponent(
      <NidoLinkSectionView
        link={null}
        isMyProfile
        flow={{ step: 'review', link: { account: ACCOUNT, state: 'invalid', reason: 'Wrong account' } }}
        onShare={jest.fn()}
      />
    )
    expect(screen.getByTestId('nidoLinkShare')).toBeDisabled()
    expect(screen.getByText('Wrong account')).toBeInTheDocument()
  })

  it('offers removal of an existing link and explains when linking is unavailable', () => {
    const onRemove = jest.fn()
    renderComponent(
      <NidoLinkSectionView
        link={{ account: ACCOUNT, state: 'expired' }}
        isMyProfile
        onStart={jest.fn()}
        onRemove={onRemove}
        unavailableReason='No key yet.'
      />
    )
    expect(screen.getByTestId('nidoLinkStart')).toBeDisabled()
    expect(screen.getByText('No key yet.')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('nidoLinkRemove'))
    expect(onRemove).toHaveBeenCalled()
  })
})
