/**
 * Roost: what a profile shows about the member's Nido link, and, on your own profile, the steps
 * to make one. Presentational only; NidoLinkSection.tsx wires it to the store and the main process.
 */

import React, { FC, useState } from 'react'
import { Box, Button, Chip, styled, TextField, Typography } from '@mui/material'
import type { NidoLinkState } from '@quiet/common'

export type NidoLinkShownState = NidoLinkState | 'checking'

export interface NidoLinkSummary {
  account: string
  expiresAt?: Date
  state: NidoLinkShownState
  reason?: string
}

export type NidoLinkFlow =
  | { step: 'idle' }
  | { step: 'entering' }
  | { step: 'signing'; account: string }
  | { step: 'review'; link: NidoLinkSummary }
  | { step: 'saving' }

export interface NidoLinkSectionViewProps {
  /** The link the profile currently shares, if any. */
  link: NidoLinkSummary | null
  isMyProfile: boolean
  flow?: NidoLinkFlow
  error?: string | null
  /** Your own profile only: why linking cannot start (for example, no Roost key yet). */
  unavailableReason?: string
  onStart?: () => void
  onSign?: (account: string) => void
  onCancel?: () => void
  onShare?: () => void
  onRemove?: () => void
}

const STATE_LABEL: Record<NidoLinkShownState, string> = {
  checking: 'Checking…',
  verified: 'Verified',
  expired: 'Expired',
  'no-longer-valid': 'No longer valid',
  invalid: 'Not valid',
  unchecked: 'Not checked',
}

const STATE_COLOR: Record<NidoLinkShownState, 'default' | 'success' | 'warning' | 'error'> = {
  checking: 'default',
  verified: 'success',
  expired: 'warning',
  'no-longer-valid': 'error',
  invalid: 'error',
  unchecked: 'default',
}

const BUTTON_HEIGHT = 32
/** The design library's secondary button border, as on the profile's Message button. */
const SECONDARY_BORDER = '#B3B3B3'

const Root = styled(Box)(({ theme }) => ({
  margin: '0 16px 16px 16px',
  padding: 16,
  border: `1px solid ${theme.palette.colors.border02}`,
  borderRadius: 8,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  '& .nido-row': { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  '& .nido-account': { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 13, overflowWrap: 'anywhere' },
  '& .nido-muted': { color: theme.palette.text.secondary, fontSize: 13, lineHeight: '18px' },
  '& .nido-error': { color: theme.palette.error.main, fontSize: 13 },
  '& .nido-actions': { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 },
  '& .nido-button': {
    height: BUTTON_HEIGHT,
    minHeight: BUTTON_HEIGHT,
    padding: '6px 12px',
    borderRadius: BUTTON_HEIGHT / 2,
    fontSize: 14,
    lineHeight: '20px',
    textTransform: 'none',
  },
  // The secondary look of the profile's Message button: a grey border in both themes, the label
  // and fill following the theme. MUI's plain outlined button would paint both in brand purple.
  '& .nido-button.MuiButton-outlined:not(.Mui-disabled)': {
    color: theme.palette.text.primary,
    backgroundColor: theme.palette.background.default,
    border: `1px solid ${SECONDARY_BORDER}`,
    '&:hover': {
      backgroundColor: theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.08)' : '#F7F7F7',
    },
  },
}))

/** `CABC…WXYZ`: enough to recognise, short enough for one line. */
export function shortAccount(account: string): string {
  return account.length > 12 ? `${account.slice(0, 4)}…${account.slice(-4)}` : account
}

function formatDate(date: Date): string {
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

const LinkSummary: FC<{ link: NidoLinkSummary }> = ({ link }) => (
  <>
    <Box className='nido-row'>
      <Typography className='nido-account' title={link.account} data-testid='nidoLinkAccount'>
        {shortAccount(link.account)}
      </Typography>
      <Chip size='small' color={STATE_COLOR[link.state]} label={STATE_LABEL[link.state]} data-testid='nidoLinkState' />
    </Box>
    {link.state !== 'verified' && link.reason && <Typography className='nido-muted'>{link.reason}</Typography>}
    {link.state === 'verified' && link.expiresAt && (
      <Typography className='nido-muted'>Valid until {formatDate(link.expiresAt)}</Typography>
    )}
  </>
)

export const NidoLinkSectionView: FC<NidoLinkSectionViewProps> = ({
  link,
  isMyProfile,
  flow = { step: 'idle' },
  error,
  unavailableReason,
  onStart,
  onSign,
  onCancel,
  onShare,
  onRemove,
}) => {
  const [account, setAccount] = useState('')
  if (!isMyProfile && link == null) return null

  const button = (
    label: string,
    onClick?: () => void,
    variant: 'outlined' | 'contained' = 'outlined',
    testId?: string
  ) => (
    <Button className='nido-button' variant={variant} onClick={onClick} disabled={onClick == null} data-testid={testId}>
      {label}
    </Button>
  )

  return (
    <Root data-testid='nidoLinkSection'>
      <Typography variant='body2' fontWeight={500}>
        Nido account
      </Typography>

      {flow.step === 'idle' && link && <LinkSummary link={link} />}
      {flow.step === 'idle' && !link && (
        <Typography className='nido-muted'>
          Link a Nido account so other members can check that it is yours. Testnet only.
        </Typography>
      )}

      {isMyProfile && flow.step === 'idle' && (
        <>
          {unavailableReason && <Typography className='nido-muted'>{unavailableReason}</Typography>}
          <Box className='nido-actions'>
            {button(
              link ? 'Link again' : 'Link Nido account',
              unavailableReason ? undefined : onStart,
              'outlined',
              'nidoLinkStart'
            )}
            {link && button('Remove link', onRemove, 'outlined', 'nidoLinkRemove')}
          </Box>
        </>
      )}

      {flow.step === 'entering' && (
        <>
          <Typography className='nido-muted'>
            Roost opens Nido in your browser and asks the account to sign a statement naming you, this community and
            your Roost key. Nothing is sent to the community until you share it.
          </Typography>
          <TextField
            size='small'
            label='Nido account address'
            placeholder='C…'
            value={account}
            onChange={e => setAccount(e.target.value.trim())}
            inputProps={{ 'data-testid': 'nidoLinkAccountInput', spellCheck: false }}
          />
          <Box className='nido-actions'>
            {button('Sign with Nido', account ? () => onSign?.(account) : undefined, 'contained', 'nidoLinkSign')}
            {button('Cancel', onCancel)}
          </Box>
        </>
      )}

      {flow.step === 'signing' && (
        <>
          <Typography className='nido-muted'>
            Waiting for Nido in your browser to sign for{' '}
            <span className='nido-account'>{shortAccount(flow.account)}</span>…
          </Typography>
          <Box className='nido-actions'>{button('Cancel', onCancel)}</Box>
        </>
      )}

      {flow.step === 'review' && (
        <>
          <LinkSummary link={flow.link} />
          <Typography className='nido-muted'>
            Share it on your profile so other members of this community can check it.
          </Typography>
          <Box className='nido-actions'>
            {button(
              'Share on my profile',
              flow.link.state === 'verified' || flow.link.state === 'unchecked' ? onShare : undefined,
              'contained',
              'nidoLinkShare'
            )}
            {button('Discard', onCancel)}
          </Box>
        </>
      )}

      {flow.step === 'saving' && <Typography className='nido-muted'>Saving your profile…</Typography>}

      {error && (
        <Typography className='nido-error' role='alert'>
          {error}
        </Typography>
      )}
    </Root>
  )
}
