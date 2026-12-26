export enum StoreKeys {
  App = 'app',
  Socket = 'socket',
  Modals = 'Modals',
  Navigation = 'Navigation',
  /** Roost: relay (TURN) settings for calls. Persisted. */
  RoostRelay = 'RoostRelay',
  /** Roost: the call in progress, if any. Not persisted. */
  RoostCall = 'RoostCall',
}
