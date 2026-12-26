import { FileMetadata } from './files'
import { NidoLinkProof } from './nidoLink'

export interface DeviceNetworkEndpoint {
  teamId: string
  userId: string
  deviceId: string
  onionAddress: string
  peerId: string
}

export interface User {
  isRegistered: boolean
  isDuplicated: boolean
  roles?: string[]
  channelIds?: string[]
  userId: string
  /** The member's current public signing key on the team's sigchain (base58). */
  signingPublicKey?: string
}

export interface UserProfileDisplayData {
  photo?: string // base64 encoded image (legacy)
  profilePhoto?: FileMetadata
  nickname: string
  bio?: string
}

export interface UserProfile {
  userId: string
  nickname: string
  photo?: string // base64 encoded image (legacy)
  fileMetadata?: FileMetadata
  bio?: string
  profilePhoto?: FileMetadata
  channels?: string[]
  /**
   * Roost: the member's link to a Nido account. `null` means "unlinked": peers merge
   * profile updates over what they hold, so removing the field would not remove the link.
   */
  nidoLink?: NidoLinkProof | null
}

// ----
// redux action payloads
// ----
export interface SaveUserProfileActionPayload {
  photo?: File
  bio?: string
  nickname?: string
}

export interface DeleteUserProfileActionPayload {
  userId: string
}

// ----
// socket payloads
// ----

export interface SetUserProfilePayload {
  profile: UserProfile
}

export interface SetUserProfileResponse {
  success: boolean
  error?: string
}

export interface UserProfilesStoredEvent {
  profiles: UserProfile[]
}

export interface NetworkEndpointsStoredEvent {
  endpoints: DeviceNetworkEndpoint[]
}

export interface CachedUserProfileRequest {
  userId: string
}

export interface CachedUserProfileResponse {
  profile?: UserProfile
}

export interface UserProfilesUpdatedPayload {
  new: UserProfile[]
  updates: UserProfile[]
}

export interface UsersUpdatedEvent {
  users: User[]
}

export interface UsersRemovedEvent {
  users: User[]
}
