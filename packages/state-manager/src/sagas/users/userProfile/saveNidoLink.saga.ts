/**
 * Roost: publish (or remove) the member's Nido link on their own user profile.
 *
 * The link rides on the profile because profiles already replicate to every member of the
 * community. Removing it writes `null`: peers merge profile updates over what they hold, so a
 * missing field would leave the old link in place. See docs/roost/DESIGN-NOTES.md, section 2.
 */

import { type PayloadAction } from '@reduxjs/toolkit'
import { apply, call, put, select } from 'typed-redux-saga'
import { SocketActions, type NidoLinkProof, type SetUserProfilePayload, type UserProfile } from '@quiet/types'
import { nidoLinkFieldProblem } from '@quiet/common'

import { type Socket, applyEmitParams } from '../../../types'
import { createLogger } from '../../../utils/logger'
import { usersActions } from '../users.slice'
import { userProfileSelectors } from './userProfile.selectors'

const logger = createLogger('saveNidoLinkSaga')

export interface SaveNidoLinkActionPayload {
  nidoLink: NidoLinkProof | null
  /** Called once the profile is saved (`null`) or saving failed (the reason). */
  onDone?: (error: string | null) => void
}

export function* saveNidoLinkSaga(socket: Socket, action: PayloadAction<SaveNidoLinkActionPayload>): Generator {
  const { nidoLink, onDone } = action.payload
  const fail = function* (error: string) {
    logger.error('Could not save the Nido link', error)
    if (onDone) yield* call(onDone, error)
  }

  const problem = nidoLinkFieldProblem(nidoLink)
  if (problem) {
    yield* fail(problem)
    return
  }
  const existing = yield* select(userProfileSelectors.myUserProfile)
  if (!existing) {
    yield* fail('Your profile has not loaded yet')
    return
  }

  const userProfile: UserProfile = { ...existing, nidoLink }
  const payload: SetUserProfilePayload = {
    profile: {
      ...userProfile,
      profilePhoto: userProfile.profilePhoto ? { ...userProfile.profilePhoto, path: null } : undefined,
    },
  }
  const response = yield* apply(socket, socket.emitWithAck, applyEmitParams(SocketActions.SET_USER_PROFILE, payload))
  if (!response?.success) {
    yield* fail(response?.error || 'Could not save your profile')
    return
  }
  yield* put(usersActions.setUserProfile(userProfile))
  if (onDone) yield* call(onDone, null)
}
