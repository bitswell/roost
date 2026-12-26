/**
 * Renderer → main: ask the OS for the microphone, and the camera when `video`, before a call
 * opens them. macOS shows its system prompt from the main process only.
 */
export const CALL_MEDIA_ACCESS_REQUEST = 'calls:request-media-access'

export interface CallMediaAccessRequest {
  video: boolean
}

export interface CallMediaAccessResult {
  microphone: 'granted' | 'denied'
  camera?: 'granted' | 'denied'
}
