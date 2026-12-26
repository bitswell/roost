/**
 * Roost: Settings → Calls. Where a member enters the relay (TURN server) calls go through.
 */
import React, { useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import Typography from '@mui/material/Typography'
import TextField from '@mui/material/TextField'
import Button from '@mui/material/Button'
import Stack from '@mui/material/Stack'
import { relaySettingsProblem, relaySettingsProblemText, type RelaySettings } from '@quiet/common'
import { relayActions } from './calls.slice'
import { callSelectors } from './calls.selectors'

export interface RelaySettingsComponentProps {
  saved: RelaySettings
  onSave: (settings: RelaySettings) => void
}

export const RelaySettingsComponent: React.FC<RelaySettingsComponentProps> = ({ saved, onSave }) => {
  const [urls, setUrls] = useState(saved.urls)
  const [sharedSecret, setSharedSecret] = useState(saved.sharedSecret)
  const [justSaved, setJustSaved] = useState(false)
  const draft = { urls, sharedSecret }
  const problem = relaySettingsProblem(draft)
  const changed = urls.trim() !== saved.urls || sharedSecret.trim() !== saved.sharedSecret
  const cleared = urls.trim() === '' && sharedSecret.trim() === ''

  return (
    <Stack spacing={2} data-testid='roost-relay-settings'>
      <Typography variant='body2'>
        Calls are relayed: sound and video always pass through a TURN server, so the person you call never learns your
        network address, and you never learn theirs. Roost will not place or answer a call without one, and never falls
        back to a direct connection.
      </Typography>
      <Typography variant='body2'>
        Whoever runs the relay can see both callers&apos; addresses, though not what is said. A relay run from
        someone&apos;s home shows that home&apos;s address to every caller; a small rented server avoids that.
      </Typography>
      <TextField
        label='Relay address'
        placeholder='turns:relay.example.org:5349'
        helperText='One or more turn: or turns: addresses, separated by spaces.'
        value={urls}
        onChange={e => {
          setUrls(e.target.value)
          setJustSaved(false)
        }}
        inputProps={{ 'data-testid': 'roost-relay-urls', spellCheck: false }}
        fullWidth
      />
      <TextField
        label='Shared secret'
        type='password'
        helperText="The relay's static-auth-secret. Roost uses it to make sign-ins that expire after a few hours; it never sends the secret itself."
        value={sharedSecret}
        onChange={e => {
          setSharedSecret(e.target.value)
          setJustSaved(false)
        }}
        inputProps={{ 'data-testid': 'roost-relay-secret', autoComplete: 'off' }}
        fullWidth
      />
      <Typography variant='body2' color='textSecondary'>
        Get both from whoever runs your community&apos;s relay. Anyone with the secret can use the relay, so share it
        only with members, and change it on the relay when someone leaves.
      </Typography>
      {problem && !cleared && (
        <Typography variant='body2' color='error' data-testid='roost-relay-problem'>
          {relaySettingsProblemText[problem]}
        </Typography>
      )}
      {justSaved && !changed && (
        <Typography variant='body2' data-testid='roost-relay-saved'>
          {cleared ? 'Relay removed. Calls are off.' : 'Saved. Calls will use this relay.'}
        </Typography>
      )}
      <Stack direction='row' spacing={1}>
        <Button
          variant='contained'
          disabled={!changed || (problem != null && !cleared)}
          onClick={() => {
            onSave(draft)
            setJustSaved(true)
          }}
          data-testid='roost-relay-save'
        >
          Save
        </Button>
        {(saved.urls !== '' || saved.sharedSecret !== '') && (
          <Button
            variant='text'
            onClick={() => {
              setUrls('')
              setSharedSecret('')
              onSave({ urls: '', sharedSecret: '' })
              setJustSaved(true)
            }}
            data-testid='roost-relay-clear'
          >
            Remove relay
          </Button>
        )}
      </Stack>
    </Stack>
  )
}

export const RelaySettingsTab: React.FC = () => {
  const dispatch = useDispatch()
  const saved = useSelector(callSelectors.relaySettings)
  return <RelaySettingsComponent saved={saved} onSave={settings => dispatch(relayActions.setRelaySettings(settings))} />
}

export default RelaySettingsTab
