import { expectSaga } from 'redux-saga-test-plan'
import { type FactoryGirl } from 'factory-girl'
import { combineReducers } from 'redux'
import { SocketActions, type Identity, type NidoLinkProof, type UserProfile } from '@quiet/types'

import { getReduxStoreFactory } from '../../..'
import { type Store } from '../../store.types'
import { prepareStore, testReducers } from '../../../utils/tests/prepareStore'
import { MockedSocket } from '../../../utils/tests/mockedSocket'
import { type Socket } from '../../../types'
import { usersActions } from '../users.slice'
import { saveNidoLinkSaga } from './saveNidoLink.saga'

const LINK: NidoLinkProof = { version: 1, statement: 'Roost account link (v1)\n…', signedMessage: 'eyJ0eXBlIjoi' }

describe('saveNidoLinkSaga', () => {
  let store: Store
  let reduxFactory: FactoryGirl
  let socket: MockedSocket
  let identity: Identity
  let userProfile: UserProfile

  beforeEach(async () => {
    socket = new MockedSocket()
    store = prepareStore().store
    reduxFactory = await getReduxStoreFactory(store)
    identity = await reduxFactory.create('Identity')
    userProfile = await reduxFactory.create('UserProfile', { userId: identity.userId })
  })

  test('publishes the link on the member’s own profile', async () => {
    socket.registerExpectedResponse(SocketActions.SET_USER_PROFILE, { success: true })
    const onDone = jest.fn()
    await expectSaga(
      saveNidoLinkSaga,
      socket as unknown as Socket,
      usersActions.saveNidoLink({ nidoLink: LINK, onDone })
    )
      .withReducer(combineReducers(testReducers))
      .withState(store.getState())
      .call.like({
        context: socket,
        fn: socket.emitWithAck,
        args: [SocketActions.SET_USER_PROFILE, { profile: { userId: identity.userId, nidoLink: LINK } }],
      })
      .put.like({ action: { type: usersActions.setUserProfile.type, payload: { nidoLink: LINK } } })
      .run()
    expect(onDone).toHaveBeenCalledWith(null)
  })

  test('removes the link by writing null', async () => {
    socket.registerExpectedResponse(SocketActions.SET_USER_PROFILE, { success: true })
    await expectSaga(saveNidoLinkSaga, socket as unknown as Socket, usersActions.saveNidoLink({ nidoLink: null }))
      .withReducer(combineReducers(testReducers))
      .withState(store.getState())
      .put.like({ action: { type: usersActions.setUserProfile.type, payload: { nidoLink: null } } })
      .run()
  })

  test('reports a failed save and leaves the profile alone', async () => {
    socket.registerExpectedResponse(SocketActions.SET_USER_PROFILE, { success: false, error: 'nope' })
    const onDone = jest.fn()
    await expectSaga(
      saveNidoLinkSaga,
      socket as unknown as Socket,
      usersActions.saveNidoLink({ nidoLink: LINK, onDone })
    )
      .withReducer(combineReducers(testReducers))
      .withState(store.getState())
      .not.put.like({ action: { type: usersActions.setUserProfile.type } })
      .run()
    expect(onDone).toHaveBeenCalledWith('nope')
  })

  test('refuses a malformed link without contacting the backend', async () => {
    const onDone = jest.fn()
    await expectSaga(
      saveNidoLinkSaga,
      socket as unknown as Socket,
      usersActions.saveNidoLink({ nidoLink: { ...LINK, extra: 1 } as unknown as NidoLinkProof, onDone })
    )
      .withReducer(combineReducers(testReducers))
      .withState(store.getState())
      .not.call.like({ context: socket, fn: socket.emitWithAck })
      .run()
    expect(onDone).toHaveBeenCalledWith('The Nido link has unexpected fields')
  })
})
