import '@testing-library/jest-dom'
import React from 'react'
import { screen } from '@testing-library/dom'
import userEvent from '@testing-library/user-event'
import { renderComponent } from '../testUtils/renderComponent'
import { type RelaySettings } from '@quiet/common'
import { RelaySettingsComponent } from './RelaySettings'

/** Holds what was saved, as the store would. */
const Saving: React.FC<{ onSave: (settings: RelaySettings) => void }> = ({ onSave }) => {
  const [saved, setSaved] = React.useState<RelaySettings>({ urls: '', sharedSecret: '' })
  return (
    <RelaySettingsComponent
      saved={saved}
      onSave={settings => {
        onSave(settings)
        setSaved(settings)
      }}
    />
  )
}

describe('RelaySettingsComponent', () => {
  it('saves a valid relay', async () => {
    const onSave = jest.fn()
    renderComponent(<Saving onSave={onSave} />)
    expect(screen.getByTestId('roost-relay-save')).toBeDisabled()
    await userEvent.type(screen.getByTestId('roost-relay-urls'), 'turns:relay.example.org:5349')
    await userEvent.type(screen.getByTestId('roost-relay-secret'), 'secret')
    await userEvent.click(screen.getByTestId('roost-relay-save'))
    expect(onSave).toHaveBeenCalledWith({ urls: 'turns:relay.example.org:5349', sharedSecret: 'secret' })
    expect(screen.getByTestId('roost-relay-saved')).toHaveTextContent('Saved')
  })

  it('refuses an address that is not a TURN address', async () => {
    renderComponent(<RelaySettingsComponent saved={{ urls: '', sharedSecret: '' }} onSave={jest.fn()} />)
    await userEvent.type(screen.getByTestId('roost-relay-urls'), 'https://relay.example.org')
    await userEvent.type(screen.getByTestId('roost-relay-secret'), 'secret')
    expect(screen.getByTestId('roost-relay-problem')).toHaveTextContent('must start with turn: or turns:')
    expect(screen.getByTestId('roost-relay-save')).toBeDisabled()
  })

  it('removes a saved relay', async () => {
    const onSave = jest.fn()
    renderComponent(
      <RelaySettingsComponent saved={{ urls: 'turn:relay.example.org', sharedSecret: 'secret' }} onSave={onSave} />
    )
    await userEvent.click(screen.getByTestId('roost-relay-clear'))
    expect(onSave).toHaveBeenCalledWith({ urls: '', sharedSecret: '' })
  })
})
