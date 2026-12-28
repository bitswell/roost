# Known issues

## Joining a space sometimes stalls

Measured on 27 December 2026 with fresh profiles joining one always-on peer over Tor.

### Fixed: the first handshake bytes were dropped

`it-ws` attaches its `message` listener only when the source is first read. The peer that accepts a
connection sends its connection-protector nonce at once, and over Tor that frame often arrives together
with the WebSocket upgrade response. The dial reads several async steps later, so the frame was lost
and the dial waited out the 60 second upgrade timeout before retrying.

`websocketOverTor/early-messages.ts` now listens from the moment the socket is created.

- Before: 4 of 7 joins stalled on this.
- After: 0 of 13.

### To do: rarer stalls, not yet diagnosed

Seen in 4 of 13 joins with the fix above. It is not known whether they are older than the fix; the
unfixed build stalled too often on the first bug to tell. Look at these if joins are flaky in tests.

1. **The connection never opens.** After `Dialing peer address` the WebSocket does not report
   `connected`. The first dial runs into the 120 second `dialTimeout`, and the retry takes about a
   minute more. Tor's own log has not been captured for this case. A plain Tor client reaches the same
   address in about 4 seconds at the same moment, so look at the HTTP tunnel and upgrade path.
2. **Admitted, but no data.** The join completes (`authJoined`, `Launched community`) in about 9
   seconds, then no channel data arrives and the message box never appears. In this run
   `Sending sync message because our chain is initialized` was logged before `Storage initialized`;
   in good runs it comes after.
3. **Sign-in times out and cannot recover.** The first auth exchange ends in `failure case TIMEOUT`
   after 30 seconds although the accepting peer has already persisted the admission. Every retry then
   fails with `ADMIT_MEMBER_LINK_MISSING`. A variant: `identify` takes 18 seconds, the first auth
   message hits the 10 second stream timeout, and the join fails with `Authentication stream failed`.

Each auth message travels on its own short-lived stream (`libp2p.auth.ts`, `sendMessage`), so a slow
or lost stream stalls the whole exchange. That is the first place to look for cases 2 and 3.
