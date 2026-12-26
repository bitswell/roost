/**
 * The WebRTC half of a Roost call: microphone and camera, and one relay-only peer connection.
 *
 * It holds no protocol state. The calls saga tells it what to do (`start-media`, `start-peer`,
 * `remote-description`, ...), and it reports back what WebRTC produced as call events: its own
 * session description once candidate gathering settles, late relay candidates, connected or
 * failed. Media streams cannot live in Redux, so the call view reads them from here through
 * `subscribe` and `snapshot`.
 */
import { ipcRenderer } from 'electron'
import { isRelayCandidate, type CallEvent, type CallIceCandidate } from '@quiet/common'
import { CALL_MEDIA_ACCESS_REQUEST, type CallMediaAccessRequest, type CallMediaAccessResult } from '../../shared/calls'
import { createLogger } from '../logger'

const logger = createLogger('calls:media')

export type CallMediaEvent = Extract<
  CallEvent,
  { type: 'local-description' | 'local-candidates' | 'connected' | 'connection-failed' | 'media-unavailable' }
>

export interface CallMediaSnapshot {
  local: MediaStream | null
  remote: MediaStream | null
}

/** How long to wait for candidate gathering before sending a description with what was found. */
const GATHERING_TIMEOUT_MS = 3000
/** Late candidates are batched, so each one does not become its own DM. */
const CANDIDATE_BATCH_MS = 300

const waitForGathering = (pc: RTCPeerConnection, timeoutMs: number): Promise<void> =>
  new Promise(resolve => {
    if (pc.iceGatheringState === 'complete') return resolve()
    const done = () => {
      clearTimeout(timer)
      pc.removeEventListener('icegatheringstatechange', onChange)
      resolve()
    }
    const onChange = () => pc.iceGatheringState === 'complete' && done()
    const timer = setTimeout(done, timeoutMs)
    pc.addEventListener('icegatheringstatechange', onChange)
  })

const requestOsMediaAccess = async (video: boolean): Promise<boolean> => {
  if (!ipcRenderer?.invoke) return true
  try {
    const request: CallMediaAccessRequest = { video }
    const result: CallMediaAccessResult | undefined = await ipcRenderer.invoke(CALL_MEDIA_ACCESS_REQUEST, request)
    return result?.microphone !== 'denied' && (!video || result?.camera !== 'denied')
  } catch {
    return true
  }
}

export class CallMedia {
  private pc: RTCPeerConnection | null = null
  private local: MediaStream | null = null
  private remote: MediaStream | null = null
  private mediaReady: Promise<MediaStream | null> = Promise.resolve(null)
  private peerReady: Promise<void> = Promise.resolve()
  private descriptionSent = false
  private pendingRemote: RTCIceCandidateInit[] = []
  private outgoing: CallIceCandidate[] = []
  private outgoingTimer: ReturnType<typeof setTimeout> | null = null
  private readonly viewers = new Set<() => void>()
  private snapshotCache: CallMediaSnapshot = { local: null, remote: null }
  /** Bumped by `close`, so work started for an earlier call cannot touch the next one. */
  private generation = 0

  private emitter: (event: CallMediaEvent) => void = () => {}

  /** Where events go. The saga sets this for the lifetime of its event channel. */
  public setEmitter(emit: (event: CallMediaEvent) => void): void {
    this.emitter = emit
  }

  public subscribe = (viewer: () => void): (() => void) => {
    this.viewers.add(viewer)
    return () => this.viewers.delete(viewer)
  }

  public snapshot = (): CallMediaSnapshot => this.snapshotCache

  private changed(): void {
    this.snapshotCache = { local: this.local, remote: this.remote }
    for (const viewer of this.viewers) viewer()
  }

  public startMedia(video: boolean): void {
    const generation = this.generation
    this.mediaReady = (async () => {
      try {
        if (!(await requestOsMediaAccess(video))) throw new Error('The system refused the microphone or camera')
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
          video: video ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false,
        })
        if (generation !== this.generation) {
          stream.getTracks().forEach(track => track.stop())
          return null
        }
        this.local = stream
        this.changed()
        return stream
      } catch (error) {
        logger.error('Could not open the microphone or camera', error)
        if (generation === this.generation) this.emitter({ type: 'media-unavailable' })
        return null
      }
    })()
  }

  /**
   * Builds the peer connection once `configuration` resolves (deriving relay credentials is
   * asynchronous). `peerReady` is set at once, so a remote description or candidates that arrive
   * meanwhile wait for the connection instead of finding none.
   */
  public startPeer(role: 'caller' | 'callee', configuration: Promise<RTCConfiguration>): void {
    const generation = this.generation
    this.descriptionSent = false

    this.peerReady = (async () => {
      const config = await configuration
      if (config.iceTransportPolicy !== 'relay') throw new Error('Calls are relay-only')
      const stream = await this.mediaReady
      if (generation !== this.generation || !stream) return
      const pc = new RTCPeerConnection(config)
      this.pc = pc

      pc.onicecandidate = event => {
        const candidate = event.candidate?.toJSON()
        // Candidates found before the description went out are already inside it.
        if (!candidate?.candidate || !this.descriptionSent || !isRelayCandidate(candidate.candidate)) return
        this.outgoing.push({
          candidate: candidate.candidate,
          sdpMid: candidate.sdpMid ?? null,
          sdpMLineIndex: candidate.sdpMLineIndex ?? null,
        })
        if (!this.outgoingTimer) this.outgoingTimer = setTimeout(() => this.flushCandidates(), CANDIDATE_BATCH_MS)
      }
      pc.ontrack = event => {
        if (generation !== this.generation) return
        this.remote = event.streams[0] ?? new MediaStream([event.track])
        this.changed()
      }
      pc.onconnectionstatechange = () => {
        if (generation !== this.generation) return
        logger.info(`Peer connection ${pc.connectionState}`)
        if (pc.connectionState === 'connected') this.emitter({ type: 'connected' })
        if (pc.connectionState === 'failed') this.emitter({ type: 'connection-failed' })
      }

      stream.getTracks().forEach(track => pc.addTrack(track, stream))
      if (role === 'caller') {
        await pc.setLocalDescription(await pc.createOffer())
        await this.sendDescription(pc, 'offer', generation)
      }
    })().catch(error => {
      logger.error('Could not start the peer connection', error)
      if (generation === this.generation) this.emitter({ type: 'connection-failed' })
    })
  }

  private async sendDescription(pc: RTCPeerConnection, kind: 'offer' | 'answer', generation: number) {
    // One DM carrying the description with its candidates beats a trickle of DMs over Tor.
    await waitForGathering(pc, GATHERING_TIMEOUT_MS)
    if (generation !== this.generation || !pc.localDescription) return
    this.descriptionSent = true
    this.emitter({ type: 'local-description', kind, sdp: pc.localDescription.sdp })
  }

  private flushCandidates(): void {
    this.outgoingTimer = null
    const candidates = this.outgoing
    this.outgoing = []
    if (candidates.length > 0) this.emitter({ type: 'local-candidates', candidates })
  }

  public async setRemoteDescription(kind: 'offer' | 'answer', sdp: string): Promise<void> {
    const generation = this.generation
    try {
      await this.peerReady
      const pc = this.pc
      if (!pc || generation !== this.generation) return
      await pc.setRemoteDescription({ type: kind, sdp })
      const pending = this.pendingRemote
      this.pendingRemote = []
      for (const candidate of pending) await pc.addIceCandidate(candidate)
      if (kind === 'offer') {
        await pc.setLocalDescription(await pc.createAnswer())
        await this.sendDescription(pc, 'answer', generation)
      }
    } catch (error) {
      logger.error(`Could not apply the ${kind}`, error)
      if (generation === this.generation) this.emitter({ type: 'connection-failed' })
    }
  }

  public async addRemoteCandidates(candidates: CallIceCandidate[]): Promise<void> {
    const pc = this.pc
    if (!pc || !pc.remoteDescription) {
      this.pendingRemote.push(...candidates)
      return
    }
    for (const candidate of candidates) {
      try {
        await pc.addIceCandidate(candidate)
      } catch (error) {
        logger.warn('Ignoring a candidate the peer connection refused', error)
      }
    }
  }

  public setMuted(muted: boolean): void {
    this.local?.getAudioTracks().forEach(track => (track.enabled = !muted))
  }

  public setCameraOff(off: boolean): void {
    this.local?.getVideoTracks().forEach(track => (track.enabled = !off))
  }

  public close(): void {
    this.generation += 1
    if (this.outgoingTimer) clearTimeout(this.outgoingTimer)
    this.outgoingTimer = null
    this.outgoing = []
    this.pendingRemote = []
    this.descriptionSent = false
    this.pc?.close()
    this.pc = null
    this.local?.getTracks().forEach(track => track.stop())
    this.local = null
    this.remote = null
    this.mediaReady = Promise.resolve(null)
    this.peerReady = Promise.resolve()
    this.changed()
  }
}

/** The one call this window can be in. */
export const callMedia = new CallMedia()
