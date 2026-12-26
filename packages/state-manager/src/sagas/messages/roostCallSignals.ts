/**
 * Roost: call signals (`MessageType.RoostCall`) arrive as DMs and are stored like any other
 * message, so a device's "which messages am I missing" check keeps working. They are not chat
 * content, though: nothing that displays messages, counts them as unread or treats them as a
 * channel's newest message should see them. This wraps such sagas so call signals never reach them.
 */
import { type PayloadAction } from '@reduxjs/toolkit'
import { isRoostCallMessage } from '@quiet/common'
import { type MessagesLoadedPayload } from '@quiet/types'

type MessagesSaga = (action: PayloadAction<MessagesLoadedPayload>) => Generator

export const withoutCallSignals = (saga: MessagesSaga): MessagesSaga =>
  function* (action: PayloadAction<MessagesLoadedPayload>): Generator {
    const messages = action.payload.messages.filter(message => !isRoostCallMessage(message))
    if (messages.length === 0) return
    yield* saga({ ...action, payload: { ...action.payload, messages } })
  }
