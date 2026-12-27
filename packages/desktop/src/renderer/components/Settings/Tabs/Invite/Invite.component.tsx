import React, { FC, useState } from 'react'
import { styled } from '@mui/material/styles'
import Button from '@mui/material/Button'
import Grid from '@mui/material/Grid'
import Typography from '@mui/material/Typography'
import CopyToClipboard from 'react-copy-to-clipboard'
import { IconButton } from '@mui/material'
import Visibility from '@mui/icons-material/Visibility'
import VisibilityOff from '@mui/icons-material/VisibilityOff'

const PREFIX = 'InviteToCommunity'

const classes = {
  link: `${PREFIX}link`,
  button: `${PREFIX}button`,
  resetButton: `${PREFIX}resetButton`,
  resetNote: `${PREFIX}resetNote`,
  bold: `${PREFIX}bold`,
  linkContainer: `${PREFIX}linkContainer`,
  eyeIcon: `${PREFIX}eyeIcon`,
  wrapper: `${PREFIX}wrapper`,
}

const StyledGrid = styled(Grid)(({ theme }) => ({
  [`& .${classes.wrapper}`]: {
    maxWidth: '100%',
  },
  // The link is body text (14/20; prototype 'Add members' I2932:3711;4391:18645).
  [`& .${classes.link}`]: {
    marginTop: theme.space.lg,
    overflowWrap: 'break-word',
    inlineSize: 'calc(100% - 40px);',
  },
  [`& .${classes.button}`]: {
    marginTop: 24,
    textTransform: 'none',
    width: '100%',
    height: 60,
    color: theme.palette.colors.white,
    backgroundColor: theme.palette.colors.quietBlue,
    '&:hover': {
      opacity: 0.7,
      backgroundColor: theme.palette.colors.quietBlue,
    },
  },
  [`& .${classes.resetButton}`]: {
    marginTop: 12,
    textTransform: 'none',
    width: '100%',
    height: 48,
  },
  [`& .${classes.resetNote}`]: {
    marginTop: 24,
  },
  [`& .${classes.bold}`]: {
    fontWeight: 500,
  },

  [`& .${classes.linkContainer}`]: {
    display: 'flex',
    flexDirection: 'row',
    flexWrap: 'nowrap',
    justifyContent: 'flex-start',
    alignItems: 'baseline',
    alignContent: 'stretch',
    maxWidth: '375px',
    position: 'relative',
  },

  [`& .${classes.eyeIcon}`]: {
    margin: theme.space.xs,
    top: theme.space.sm,
    position: 'absolute',
    right: '0',
  },
}))

export interface InviteComponentProps {
  invitationLink: string
  revealInputValue: boolean
  handleClickInputReveal: () => void
  /** Roost: revoke the current link and show a new one. Omitted where resetting is not offered. */
  handleResetLink?: () => void
}

export const InviteComponent: FC<InviteComponentProps> = ({
  invitationLink,
  revealInputValue,
  handleClickInputReveal,
  handleResetLink,
}) => {
  const [confirmingReset, setConfirmingReset] = useState<boolean>(false)
  const hiddenInvitationLink = '••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••'
  if (!invitationLink) {
    return (
      <StyledGrid container direction='column'>
        <Grid item>
          <Typography variant='h5'>Only admins can invite new members</Typography>
        </Grid>
        <Grid item>
          <Typography variant='body2'>
            Only admins can invite new members to this community. Ask the community creator for a link to share.
          </Typography>
        </Grid>
      </StyledGrid>
    )
  }
  return (
    <StyledGrid container direction='column'>
      <Grid item className={classes.wrapper}>
        <Grid item>
          <Typography variant='h5'>Your community link</Typography>
        </Grid>
        <Grid item>
          <Typography variant='body2'>
            Anyone with Roost app can follow this link to join this community.
            <br /> Only share with people you trust.
          </Typography>
          <Grid item className={classes.linkContainer}>
            <Typography variant='body2' className={classes.link} data-testid='invitation-link'>
              {revealInputValue ? invitationLink : hiddenInvitationLink}
            </Typography>
            <IconButton
              data-testid='show-invitation-link'
              size='small'
              onClick={handleClickInputReveal}
              className={classes.eyeIcon}
            >
              {!revealInputValue ? (
                <VisibilityOff color='primary' fontSize='small' />
              ) : (
                <Visibility color='primary' fontSize='small' />
              )}
            </IconButton>
          </Grid>
        </Grid>
      </Grid>
      <Grid>
        <CopyToClipboard text={invitationLink}>
          <Button data-testid='copy-invitation-link' className={classes.button}>
            Copy to clipboard
          </Button>
        </CopyToClipboard>
      </Grid>
      {handleResetLink && !confirmingReset && (
        <Grid>
          <Button
            data-testid='reset-invitation-link'
            variant='outlined'
            className={classes.resetButton}
            onClick={() => setConfirmingReset(true)}
          >
            Reset invite link
          </Button>
        </Grid>
      )}
      {handleResetLink && confirmingReset && (
        <Grid>
          <Typography variant='body2' className={classes.resetNote} data-testid='reset-invitation-link-note'>
            The current link will stop letting new people join. People who already joined stay. You will need to send
            the new link to anyone who has not joined yet.
          </Typography>
          <Button
            data-testid='confirm-reset-invitation-link'
            variant='outlined'
            color='error'
            className={classes.resetButton}
            onClick={() => {
              setConfirmingReset(false)
              handleResetLink()
            }}
          >
            Reset and make a new link
          </Button>
          <Button
            data-testid='cancel-reset-invitation-link'
            className={classes.resetButton}
            onClick={() => setConfirmingReset(false)}
          >
            Keep the current link
          </Button>
        </Grid>
      )}
    </StyledGrid>
  )
}
