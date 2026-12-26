import { type PayloadAction } from '@reduxjs/toolkit'
import { type ChannelMessage, MessageType, type MessagesLoadedPayload } from '@quiet/types'
import { withoutCallSignals } from './roostCallSignals'

const message = (id: string, type: MessageType): ChannelMessage => ({
  id,
  type,
  message: type === MessageType.RoostCall ? '{"v":1}' : 'hello',
  createdAt: 1,
  channelId: 'dm_x',
  userId: 'u',
})

const action = (messages: ChannelMessage[]): PayloadAction<MessagesLoadedPayload> => ({
  type: 'Messages/addMessages',
  payload: { messages, isVerified: true },
})

describe('withoutCallSignals', () => {
  it('hands the wrapped saga only chat messages', () => {
    const seen: string[][] = []
    const saga = function* (a: PayloadAction<MessagesLoadedPayload>): Generator {
      seen.push(a.payload.messages.map(m => m.id))
      yield undefined
    }
    const run = (a: PayloadAction<MessagesLoadedPayload>) => [...withoutCallSignals(saga)(a)]

    run(action([message('1', MessageType.Basic), message('2', MessageType.RoostCall), message('3', MessageType.Image)]))
    expect(seen).toEqual([['1', '3']])
  })

  it('skips the wrapped saga when a batch holds only call signals', () => {
    const saga = jest.fn(function* (): Generator {})
    ;[...withoutCallSignals(saga)(action([message('1', MessageType.RoostCall)]))]
    expect(saga).not.toHaveBeenCalled()
  })

  it('keeps the rest of the payload', () => {
    let payload: MessagesLoadedPayload | undefined
    const saga = function* (a: PayloadAction<MessagesLoadedPayload>): Generator {
      payload = a.payload
      yield undefined
    }
    ;[
      ...withoutCallSignals(saga)({
        ...action([message('1', MessageType.Basic)]),
        payload: { messages: [message('1', MessageType.Basic)], isVerified: false, isLocal: true },
      }),
    ]
    expect(payload).toMatchObject({ isVerified: false, isLocal: true })
  })
})
