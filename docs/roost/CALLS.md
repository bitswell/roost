# Roost calls

One-to-one voice and video calls in Roost's desktop app. Design: [DESIGN-NOTES.md](DESIGN-NOTES.md) section 3.

## What a call does

- **Call setup goes through the direct message.** Ring, accept, decline, offer, answer, network candidates and hang-up are each sent as a direct message of type `RoostCall` (`MessageType.RoostCall`). Direct messages are end-to-end encrypted between the two accounts, so there is no signalling server and nobody else in the community can read call setup. Call signals are stored in the DM's history like any other message, but the app never shows them in the chat, never counts them as unread and never raises a message notification for them.
- **Sound and video always go through a relay.** The peer connection is built with `iceTransportPolicy: 'relay'`, so WebRTC only gathers and uses relay (TURN) candidates. Candidates that are not relay candidates are also stripped from anything sent or received. The other person never learns your network address, and you never learn theirs.
- **No relay, no call.** With no relay configured the app refuses to place a call and says why. If you are rung without a relay, the ring shows and says why you cannot answer; the caller is told you have no relay. It never falls back to a direct connection.
- **Several devices.** Every device on the callee's account rings. The first one to answer takes the call and the others stop ringing. Each signal names the device that sent it, and once a device has answered, the device it is meant for.
- **Old signals are ignored.** A device catching up on a DM's history replays old call signals. Anything older than a minute does not ring or touch a call.

Code:

| Piece | Where |
| --- | --- |
| Wire format and checks | `packages/common/src/calls/callSignal.ts` |
| State machine (pure, all protocol rules) | `packages/common/src/calls/callMachine.ts` |
| Relay settings, credentials, relay-only `RTCConfiguration` | `packages/common/src/calls/turnCredentials.ts` |
| Saga that runs the machine | `packages/desktop/src/renderer/calls/calls.saga.ts` |
| WebRTC, microphone and camera | `packages/desktop/src/renderer/calls/callMedia.ts` |
| Call buttons, call panel, Settings → Calls | `packages/desktop/src/renderer/calls/*.tsx` |
| OS microphone and camera permission | `packages/desktop/src/main/callPermission.ts` |
| Keeping signals out of chat, unread and notifications | `packages/state-manager/src/sagas/messages/roostCallSignals.ts` |

## The relay

The relay is a TURN server, such as [coturn](https://github.com/coturn/coturn), run by someone in the community. Each member enters its address and shared secret in **Settings → Calls**.

**What the relay's operator can see:** both callers' network addresses, when calls happen and how long they last. Not what is said: WebRTC encrypts the media (DTLS-SRTP) between the two apps. A relay run from someone's home shows that home's address to every caller. A small rented server, or a tunnel from a home relay out to one, avoids that.

### Credentials: who issues them

Nothing is baked into the app. Roost uses coturn's time-limited credentials (the "REST API" scheme, `use-auth-secret` with `static-auth-secret`):

```
username   = "<unix expiry time>:<random label>"
credential = base64(HMAC-SHA1(shared secret, username))
```

The relay recomputes the HMAC with the same secret and refuses the username once its expiry has passed. Credentials last six hours and are made fresh for every call. The label is random, so the relay's logs do not name the Roost user.

**Today, each member's own app issues its credentials,** from the shared secret entered in Settings → Calls. That means:

- Every member who can call holds the shared secret. Anyone with it can use the relay. Share it only with members.
- Removing a member's access means changing the secret on the relay and giving the new one to everyone else.
- The secret is stored on the device with the rest of the app's settings. It is never sent to anyone.

**Not built yet:** issuing credentials from an always-on member's peer, so that other members never hold the secret and leaving the community ends relay access on its own. That is the planned next step (design notes section 3).

### A throwaway relay for testing

On a machine with Docker (do not do this on a shared server without thinking about who can reach it):

```sh
docker run --rm -p 3478:3478 -p 3478:3478/udp -p 49160-49200:49160-49200/udp \
  coturn/coturn -n --log-file=stdout \
  --listening-port=3478 --min-port=49160 --max-port=49200 \
  --use-auth-secret --static-auth-secret=change-me \
  --realm=roost.test --external-ip=<this machine's LAN address> \
  --no-tls --no-dtls --fingerprint
```

Then in Settings → Calls enter `turn:<this machine's LAN address>:3478` and the secret `change-me`. For a real relay use `turns:` on port 5349 with a certificate, and keep `static-auth-secret` out of shell history.

## Out of scope for this version

Group calls, a forwarding server (SFU), frame-level end-to-end encryption, calls on mobile, and screen sharing.
