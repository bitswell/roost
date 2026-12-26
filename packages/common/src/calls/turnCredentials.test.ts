import { createHmac, webcrypto } from 'crypto'
import {
  buildRelayOnlyRtcConfiguration,
  deriveTurnCredentials,
  isRelayCandidate,
  isRelayConfigured,
  keepOnlyRelayCandidates,
  relaySettingsProblem,
  splitTurnUrls,
} from './turnCredentials'

if (!globalThis.crypto) Object.defineProperty(globalThis, 'crypto', { value: webcrypto })

describe('relay settings', () => {
  it('accepts turn and turns URLs', () => {
    for (const urls of [
      'turn:relay.example.org',
      'turns:relay.example.org:5349',
      'turn:203.0.113.7:3478?transport=udp',
      'turn:[2001:db8::1]:3478?transport=tcp',
      'turn:relay.example.org:3478, turns:relay.example.org:5349',
    ]) {
      expect(relaySettingsProblem({ urls, sharedSecret: 's' })).toBeNull()
    }
  })

  it('says what is wrong', () => {
    expect(relaySettingsProblem(undefined)).toBe('missing-url')
    expect(relaySettingsProblem({ urls: '  ', sharedSecret: 's' })).toBe('missing-url')
    expect(relaySettingsProblem({ urls: 'stun:stun.example.org', sharedSecret: 's' })).toBe('invalid-url')
    expect(relaySettingsProblem({ urls: 'https://relay.example.org', sharedSecret: 's' })).toBe('invalid-url')
    expect(relaySettingsProblem({ urls: 'turn:a turn:b turn:c turn:d turn:e', sharedSecret: 's' })).toBe(
      'too-many-urls'
    )
    expect(relaySettingsProblem({ urls: 'turn:relay.example.org', sharedSecret: ' ' })).toBe('missing-secret')
    expect(isRelayConfigured({ urls: 'turn:relay.example.org' })).toBe(false)
  })

  it('splits on commas and whitespace', () => {
    expect(splitTurnUrls(' turn:a,turn:b\nturns:c ')).toEqual(['turn:a', 'turn:b', 'turns:c'])
  })
})

describe('relay credentials', () => {
  it('follow the coturn REST API scheme', async () => {
    const nowMs = 1_800_000_000_000
    const creds = await deriveTurnCredentials({ sharedSecret: 'north', label: 'roost-abc', nowMs, ttlSeconds: 600 })
    expect(creds.expiresAt).toBe(1_800_000_600)
    expect(creds.username).toBe('1800000600:roost-abc')
    // What coturn computes from `static-auth-secret=north` for that username.
    expect(creds.credential).toBe(createHmac('sha1', 'north').update(creds.username).digest('base64'))
  })

  it('refuses a missing secret, a bad label or a bad lifetime', async () => {
    await expect(deriveTurnCredentials({ sharedSecret: '', label: 'x', nowMs: 0 })).rejects.toThrow()
    await expect(deriveTurnCredentials({ sharedSecret: 's', label: 'a:b', nowMs: 0 })).rejects.toThrow()
    await expect(deriveTurnCredentials({ sharedSecret: 's', label: 'x', nowMs: 0, ttlSeconds: 0 })).rejects.toThrow()
  })
})

describe('relay-only configuration', () => {
  const settings = { urls: 'turns:relay.example.org:5349', sharedSecret: 's' }

  it('only ever allows relay candidates', () => {
    const config = buildRelayOnlyRtcConfiguration(settings, { username: 'u', credential: 'c' })
    expect(config.iceTransportPolicy).toBe('relay')
    expect(config.iceServers).toEqual([{ urls: ['turns:relay.example.org:5349'], username: 'u', credential: 'c' }])
  })

  it('refuses to build one without a relay', () => {
    expect(() =>
      buildRelayOnlyRtcConfiguration({ urls: '', sharedSecret: 's' }, { username: 'u', credential: 'c' })
    ).toThrow(/No relay/)
  })

  it('tells relay candidates from the rest', () => {
    expect(isRelayCandidate('candidate:1 1 udp 41885439 203.0.113.7 61234 typ relay raddr 0.0.0.0 rport 0')).toBe(true)
    expect(isRelayCandidate('candidate:2 1 udp 2122260223 192.168.1.4 54400 typ host generation 0')).toBe(false)
    expect(isRelayCandidate('candidate:3 1 udp 1686052607 198.51.100.2 54400 typ srflx raddr 192.168.1.4')).toBe(false)
  })
})

describe('keepOnlyRelayCandidates', () => {
  it('drops host and reflexive candidate lines and keeps everything else', () => {
    const sdp = [
      'v=0',
      'm=audio 9 UDP/TLS/RTP/SAVPF 111',
      'a=candidate:1 1 udp 2122260223 192.168.1.4 54400 typ host generation 0',
      'a=candidate:2 1 udp 1686052607 198.51.100.2 54400 typ srflx raddr 192.168.1.4 rport 54400',
      'a=candidate:3 1 udp 41885439 203.0.113.7 61234 typ relay raddr 198.51.100.2 rport 54400',
      'a=end-of-candidates',
      '',
    ].join('\r\n')
    expect(keepOnlyRelayCandidates(sdp)).toBe(
      [
        'v=0',
        'm=audio 9 UDP/TLS/RTP/SAVPF 111',
        'a=candidate:3 1 udp 41885439 203.0.113.7 61234 typ relay raddr 198.51.100.2 rport 54400',
        'a=end-of-candidates',
        '',
      ].join('\r\n')
    )
  })
})
