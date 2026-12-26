/**
 * Relay (TURN) configuration and short-lived relay credentials for Roost calls.
 *
 * Calls are relay-only: media always passes through a TURN server, so neither caller learns the
 * other's network address. The relay's operator does see both addresses.
 *
 * Credentials follow the coturn "REST API" scheme (`use-auth-secret` with `static-auth-secret`):
 *
 *   username   = "<unix expiry seconds>:<label>"
 *   credential = base64(HMAC-SHA1(shared secret, username))
 *
 * The relay recomputes the HMAC from the same shared secret and refuses the username once its
 * expiry has passed. So no long-lived password is ever handed to WebRTC, and nothing is baked into
 * the app: the relay URL and its shared secret are entered in settings by whoever runs the relay.
 *
 * Who issues them, today: each member's own app, from the shared secret configured in settings.
 * Anyone holding that secret can mint credentials, so it is as sensitive as the relay itself, and
 * revoking a member means rotating it. Issuing credentials from an always-on member's peer, so
 * other members never hold the secret, is a planned follow-up (docs/roost/DESIGN-NOTES.md §3).
 */

export interface RelaySettings {
  /** One or more `turn:` / `turns:` URLs, separated by whitespace or commas. */
  urls: string
  /** The relay's `static-auth-secret`. */
  sharedSecret: string
}

export interface TurnCredentials {
  username: string
  credential: string
  /** Unix seconds. */
  expiresAt: number
}

/** Long enough for a long call (the relay checks the expiry again whenever an allocation is refreshed). */
export const DEFAULT_TURN_CREDENTIAL_TTL_SECONDS = 6 * 60 * 60

const MAX_URLS = 4
const TURN_URL = /^turns?:(\[[0-9a-fA-F:.]+\]|[A-Za-z0-9.-]+)(:\d{1,5})?(\?transport=(udp|tcp))?$/

export type RelaySettingsProblem = 'missing-url' | 'invalid-url' | 'too-many-urls' | 'missing-secret'

export const splitTurnUrls = (urls: string): string[] =>
  urls
    .split(/[\s,]+/)
    .map(url => url.trim())
    .filter(url => url.length > 0)

/** Why these settings cannot place a call, or null when they can. */
export const relaySettingsProblem = (settings: Partial<RelaySettings> | undefined): RelaySettingsProblem | null => {
  const urls = splitTurnUrls(settings?.urls ?? '')
  if (urls.length === 0) return 'missing-url'
  if (urls.length > MAX_URLS) return 'too-many-urls'
  if (!urls.every(url => TURN_URL.test(url))) return 'invalid-url'
  if (!settings?.sharedSecret || settings.sharedSecret.trim().length === 0) return 'missing-secret'
  return null
}

export const isRelayConfigured = (settings: Partial<RelaySettings> | undefined): boolean =>
  relaySettingsProblem(settings) === null

export const relaySettingsProblemText: Record<RelaySettingsProblem, string> = {
  'missing-url': 'No relay is set up. Add a TURN server in Settings → Calls.',
  'invalid-url': 'The relay address must start with turn: or turns:, for example turns:relay.example.org:5349.',
  'too-many-urls': `Enter at most ${MAX_URLS} relay addresses.`,
  'missing-secret': "The relay's shared secret is missing. Add it in Settings → Calls.",
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** Standard base64 with padding, without relying on `btoa` or `Buffer` being present. */
const toBase64 = (bytes: Uint8Array): string => {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0)
    out += BASE64[(n >> 18) & 63] + BASE64[(n >> 12) & 63]
    out += i + 1 < bytes.length ? BASE64[(n >> 6) & 63] : '='
    out += i + 2 < bytes.length ? BASE64[n & 63] : '='
  }
  return out
}

/** HMAC-SHA1 with Web Crypto, which both Node and the renderer provide. */
export const hmacSha1Base64 = async (secret: string, message: string): Promise<string> => {
  const encoder = new TextEncoder()
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  )
  const mac = await globalThis.crypto.subtle.sign('HMAC', key, encoder.encode(message))
  return toBase64(new Uint8Array(mac))
}

/**
 * Mints credentials valid for `ttlSeconds` from `nowMs`. The label after the colon is what the
 * relay logs; callers pass a random one so the relay's logs do not name the Roost user.
 */
export const deriveTurnCredentials = async ({
  sharedSecret,
  label,
  nowMs,
  ttlSeconds = DEFAULT_TURN_CREDENTIAL_TTL_SECONDS,
}: {
  sharedSecret: string
  label: string
  nowMs: number
  ttlSeconds?: number
}): Promise<TurnCredentials> => {
  if (!sharedSecret) throw new Error('A relay shared secret is required')
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(label)) throw new Error('Invalid relay credential label')
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) throw new Error('Invalid relay credential lifetime')
  const expiresAt = Math.floor(nowMs / 1000) + ttlSeconds
  const username = `${expiresAt}:${label}`
  return { username, credential: await hmacSha1Base64(sharedSecret, username), expiresAt }
}

/**
 * The `RTCConfiguration` for a call. `iceTransportPolicy: 'relay'` makes WebRTC gather and use
 * relay candidates only, so a call never falls back to a direct connection that would reveal
 * either side's address. Throws when the settings cannot place a call.
 */
export const buildRelayOnlyRtcConfiguration = (
  settings: RelaySettings,
  credentials: Pick<TurnCredentials, 'username' | 'credential'>
): RTCConfiguration => {
  const problem = relaySettingsProblem(settings)
  if (problem) throw new Error(relaySettingsProblemText[problem])
  return {
    iceServers: [
      { urls: splitTurnUrls(settings.urls), username: credentials.username, credential: credentials.credential },
    ],
    iceTransportPolicy: 'relay',
    bundlePolicy: 'max-bundle',
    rtcpMuxPolicy: 'require',
  }
}

/** True for a relay candidate line; anything else must never be sent or used on a call. */
export const isRelayCandidate = (candidate: string): boolean => / typ relay( |$)/.test(candidate)

/**
 * Removes every candidate line that is not a relay candidate from a session description. With
 * `iceTransportPolicy: 'relay'` the local side never produces any, but a description from the
 * other side could still name addresses this side should never try.
 */
export const keepOnlyRelayCandidates = (sdp: string): string =>
  sdp
    .split(/\r?\n/)
    .filter(line => !line.startsWith('a=candidate:') || isRelayCandidate(line))
    .join('\r\n')
