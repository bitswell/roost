import { isCallMediaRequest, resolveCallMediaAccess } from './callPermission'

jest.mock('electron', () => ({
  ipcMain: { handle: jest.fn() },
  systemPreferences: { askForMediaAccess: jest.fn(), getMediaAccessStatus: jest.fn() },
}))

describe('isCallMediaRequest', () => {
  it('accepts the microphone, alone or with the camera', () => {
    expect(isCallMediaRequest(['audio'])).toBe(true)
    expect(isCallMediaRequest(['audio', 'video'])).toBe(true)
    expect(isCallMediaRequest(['video'])).toBe(true)
  })

  it('refuses a request that names nothing or something else', () => {
    expect(isCallMediaRequest([])).toBe(false)
    expect(isCallMediaRequest(undefined)).toBe(false)
    expect(isCallMediaRequest(['audio', 'screen'])).toBe(false)
  })
})

describe('resolveCallMediaAccess', () => {
  const preferences = () => ({
    askForMediaAccess: jest.fn<Promise<boolean>, ['microphone' | 'camera']>(),
    getMediaAccessStatus: jest.fn(),
  })

  it('asks macOS for the microphone only, on a voice call', async () => {
    const prefs = preferences()
    prefs.askForMediaAccess.mockResolvedValue(true)
    await expect(resolveCallMediaAccess('darwin', { video: false }, prefs)).resolves.toEqual({ microphone: 'granted' })
    expect(prefs.askForMediaAccess).toHaveBeenCalledTimes(1)
    expect(prefs.askForMediaAccess).toHaveBeenCalledWith('microphone')
  })

  it('asks macOS for the camera too, on a video call, and reports a refusal', async () => {
    const prefs = preferences()
    prefs.askForMediaAccess.mockImplementation(async media => media === 'microphone')
    await expect(resolveCallMediaAccess('darwin', { video: true }, prefs)).resolves.toEqual({
      microphone: 'granted',
      camera: 'denied',
    })
  })

  it('reads the Windows privacy setting', async () => {
    const prefs = preferences()
    prefs.getMediaAccessStatus.mockImplementation(media => (media === 'microphone' ? 'denied' : 'granted'))
    await expect(resolveCallMediaAccess('win32', { video: true }, prefs)).resolves.toEqual({
      microphone: 'denied',
      camera: 'granted',
    })
  })

  it('leaves Linux to getUserMedia', async () => {
    const prefs = preferences()
    await expect(resolveCallMediaAccess('linux', { video: true }, prefs)).resolves.toEqual({
      microphone: 'granted',
      camera: 'granted',
    })
    expect(prefs.askForMediaAccess).not.toHaveBeenCalled()
  })
})
