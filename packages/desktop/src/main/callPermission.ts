/**
 * Roost: microphone and camera for calls.
 *
 * `cameraPermission.ts` gates which renderer may open media at all; this file adds what a call
 * needs on top: the microphone alongside the camera, and the OS prompt for both before
 * getUserMedia runs. As with the camera, macOS also needs both declared at packaging time:
 * `NSMicrophoneUsageDescription` in `mac.extendInfo` (package.json) and
 * `com.apple.security.device.audio-input` in build/entitlements.mac.plist.
 */
import { ipcMain, systemPreferences } from 'electron'
import { CALL_MEDIA_ACCESS_REQUEST, type CallMediaAccessRequest, type CallMediaAccessResult } from '../shared/calls'
import { createLogger } from './logger'

const logger = createLogger('callPermission')

/**
 * A request a call can make: the microphone, optionally with the camera. A request naming nothing
 * (how Electron 44 reports screen capture) is not one.
 */
export const isCallMediaRequest = (mediaTypes: unknown): boolean =>
  Array.isArray(mediaTypes) && mediaTypes.length > 0 && mediaTypes.every(type => type === 'audio' || type === 'video')

type MediaAccessPreferences = Pick<typeof systemPreferences, 'askForMediaAccess' | 'getMediaAccessStatus'>

const access = async (
  platform: NodeJS.Platform,
  preferences: MediaAccessPreferences,
  media: 'microphone' | 'camera'
): Promise<'granted' | 'denied'> => {
  if (platform === 'darwin') return (await preferences.askForMediaAccess(media)) ? 'granted' : 'denied'
  if (platform === 'win32') return preferences.getMediaAccessStatus(media) === 'denied' ? 'denied' : 'granted'
  return 'granted'
}

/** Asks the OS for the microphone, and the camera for a video call. */
export const resolveCallMediaAccess = async (
  platform: NodeJS.Platform,
  request: CallMediaAccessRequest,
  preferences: MediaAccessPreferences = systemPreferences
): Promise<CallMediaAccessResult> => {
  const result: CallMediaAccessResult = { microphone: await access(platform, preferences, 'microphone') }
  if (request?.video === true) result.camera = await access(platform, preferences, 'camera')
  return result
}

export const registerCallMediaAccessHandler = (platform: NodeJS.Platform = process.platform): void => {
  ipcMain.handle(CALL_MEDIA_ACCESS_REQUEST, async (_event, request: CallMediaAccessRequest) => {
    const result = await resolveCallMediaAccess(platform, { video: request?.video === true })
    logger.info(`Call media access on ${platform}: microphone ${result.microphone}, camera ${result.camera ?? 'n/a'}`)
    return result
  })
}
