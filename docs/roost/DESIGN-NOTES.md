# Roost design notes

Roost is a fork of [Quiet](https://github.com/TryQuiet/quiet). These notes cover what Roost adds or plans to add on top of it. Each section says what exists today and what is only a design.

Rule for all of it: new behaviour lives in new files where possible, so that Roost can keep merging upstream Quiet.

## 1. Account recovery through trusted members

**Status:** the secret-splitting code exists and is tested (`packages/common/src/recoveryShares.ts`). Nothing else in this section is built.

A [Nido](https://github.com/nidohq/nido) recovery kit is a small JSON document: `version`, `network`, `account`, `enrollmentId` and a 32-byte `secret`. Whoever holds the secret can prove ownership of the account and recover it. Nido's wallet never stores the kit, so losing it means losing that recovery route.

Roost lets the owner spread the kit across people they trust:

1. The owner picks members of a community and a threshold, for example 3 of 5.
2. Roost splits the `secret` with Shamir's secret sharing. Any 3 shares rebuild it. Any 2 reveal nothing about it.
3. Each share goes to one member as a direct message, with the kit's public fields (`network`, `account`, `enrollmentId`) alongside. The member's app files it under "recovery shares I hold", not in the chat history.
4. To recover, the owner (on a new device, as a new Roost member) asks each holder. Each holder confirms out of band that it is really the owner, then releases their share. When enough arrive, Roost rebuilds the kit and hands it to Nido's `/security/recover/` page.

Things this design has to get right, none of which are built:

- **Holders must not release to an impostor.** The request carries the Nido account address, and the holder's app should show it and require a deliberate confirmation. A voice or video call with the owner (section 3) is the intended check.
- **Shares at rest.** A share is as sensitive as a fraction of a password. It must be stored encrypted on the holder's device and excluded from message sync to the rest of the community.
- **Tampering.** A wrong share silently yields a wrong secret. Each share needs an authentication tag, or the rebuilt kit must be verified against the account before it is used.
- **Removed members.** A member who leaves still holds their share. Rotating means making a new kit in Nido and a new split.
- **How this sits beside Nido's guardians.** Nido already supports recovery by a quorum of guardians who approve on chain. Guardians need Nido accounts or Stellar wallets; share holders only need Roost. The two can be combined (Nido's policy allows "guardian quorum", "kit proof" or both), but a kit split 3-of-5 is only as strong as any 3 of those 5 people.

Nothing here changes Nido or Perch.

## 2. Signing in with Nido

**Status:** the sign-a-message link is built for desktop, on Stellar testnet only. A member can link a Nido account from their profile, share it with the community, and every member checks it themselves. The OpenID Connect route below is not built. Mobile has no linking or checking yet.

Goal: a member can show the community "this Roost user controls Nido account C…", and others can check it.

Two existing Nido mechanisms fit, and Roost should reuse them instead of inventing a third:

- **Sign a message.** Nido's wallet has a per-account signing page (`/sign/?kind=message`) that dApps open with a return URL (`packages/stellar-wallets-kit-module/src/urls.ts`, `signMessageUrl`). Roost would ask the account to sign a statement binding the Roost user's public key, the community id, the account address and an expiry. Other members verify the signature against the account's on-chain signer rules.
- **OpenID Connect.** The "Sign in with Nido" provider in the inbox work (pull request 148 on the Bitswell fork of Nido) gives an app a private per-app user id and a hidden email alias. It currently runs only with test keys and is not deployed.

### What exists

- **Statement** (`packages/common/src/nidoLink/statement.ts`). Nine lines of UTF-8 text joined by LF: the header `Roost account link (v1)`, a fixed sentence saying what the statement is for, then `network`, `account`, `community` (team id), `member` (user id), `member-key` (the member's public signing key on the team's sigchain), `issued` and `expires`. The header is the domain-separation prefix and carries the version. Parsing accepts only text that re-encodes to exactly the same bytes. Links last 90 days by default and at most 366.
- **Signing** (`packages/desktop/src/main/nidoLink.ts`). The desktop app opens the account's Nido page, `https://<account>.nido.fyi/sign/?kind=message`, in the member's browser, where their passkey lives. Nido returns the result by redirecting to the return URL, and accepts plain http only on loopback, so the app listens on `127.0.0.1` on a random port for one ceremony, at a path with a random nonce. Nido hashes the message under its own prefix (`Nido signed message (v1):\n`), so the signature can never be replayed as a transaction authorization.
- **Publishing** (`packages/state-manager/src/sagas/users/userProfile/saveNidoLink.saga.ts`). After signing, the member sees the result checked and chooses whether to share it. Sharing writes `{ version, statement, signedMessage }` to the `nidoLink` field of their user profile, which already replicates to every member. Removing writes `null`, because peers merge profile updates over what they hold. The backend refuses a malformed or oversized field (`packages/common/src/nidoLink/proof.ts`). The backend also now puts each member's sigchain signing key on the `User` record it sends the client.
- **Checking** (`packages/common/src/nidoLink/verify.ts`, `assertion.ts`, `signers.ts`, `soroban.ts`). Each viewer checks the WebAuthn assertion (challenge, origin `https://<account>.nido.fyi` or `test.nido.fyi`, relying party, user presence and verification, P-256 signature). They also check that the statement names this member, this community and the member's current key. Then they read the account's `configuration()` from testnet through public RPC simulation and confirm that the signing passkey is an external signer of a live, non-recovery rule that governs the whole account. Roost carries no Stellar SDK: `soroban.ts` holds the small part of the XDR this needs. The profile shows **Verified**, **Expired**, **No longer valid** (the passkey was removed from the account, the account is gone, or the member's Roost key changed), **Not valid**, or **Not checked** (testnet unreachable). Results are cached for five minutes.

### Open questions for the owner

- Which of the two mechanisms is the product direction. Sign-a-message is built; OpenID Connect would add a per-app user id and an email alias but needs a deployed provider.
- Whether the link is visible to the whole community or only on request. Today it is on the profile, so every member sees it once the member shares it.
- What a verifier does when the account's signers change after the link was made. Today the link shows "No longer valid" as soon as the signing passkey is no longer a signer, and the member has to link again. An alternative would accept the link if any current signer re-confirms it.
- Whether a signer on a rule with policies should count. Today any external signer on an account-wide admin rule counts, and policies such as thresholds are not evaluated. On a hybrid passkey and ML-DSA account, the passkey alone counts as proof of control.
- Whether a change of the member's Roost signing key (sigchain key rotation) should break the link. Today it does.
- Privacy: checking a link sends the account address from the viewer's machine straight to Stellar's public testnet RPC server, outside Tor. Options are routing it through the backend over Tor, or running a community RPC endpoint.
- Mobile: Nido's return-URL flow needs an https or loopback origin; the mobile app would need a universal link or a copy-and-paste fallback.
- Mainnet: nothing here touches mainnet. Roost signs on `nido.fyi`, which hosts Nido's testnet wallet today, and also accepts `test.nido.fyi`, which Nido reserves as its testnet apex. If `nido.fyi` becomes the mainnet wallet, Roost should sign on `test.nido.fyi` instead. A mainnet account could not pass the check, because it does not exist on testnet. Supporting mainnet needs a decision on which Nido host and RPC server to trust.

## 3. Voice and video calls

**Status:** design only. Quiet has no calls.

- **Call setup** (offer, answer, network candidates, ring, accept, decline, hang up) travels as ordinary end-to-end-encrypted Roost direct messages. No signalling server.
- **Media** goes over WebRTC. To keep callers' network addresses hidden from each other, connections are relay-only (`iceTransportPolicy: 'relay'`) through a TURN server. With no relay configured the app refuses to place a call and says why; it never falls back to a direct connection.
- **The trade-off to state plainly:** the relay's operator sees both callers' addresses, and a relay run from someone's home shows that home's address to every caller. A small rented server, or a tunnel from a home relay out to one, avoids that.
- **Relay credentials** should be short-lived (time-limited HMAC credentials), issued by an always-on member's peer, never a shared password baked into the app.
- **Out of scope for a first version:** group calls, a forwarding server, and frame-level end-to-end encryption for groups.

## 4. Email into Roost

**Status:** design only in Roost. The receiving half exists elsewhere.

The inbox work on the Bitswell fork of Nido (branch `nido-inbox`, about forty open pull requests) already has: per-sender aliases at a mail domain, a gateway that seals each message to the alias's key on arrival so no plain text is kept, and a relay that holds sealed mail. Outbound mail from an alias is a design there, not code.

Roost should bridge to that, not rebuild it:

- A bridge on an always-on Roost peer fetches sealed mail for the owner's aliases and posts each message into a one-sender channel named for the alias.
- The alias's private key stays with the owner's devices. The bridge either runs on a device that has it, or delivers still-sealed messages that the owner's app opens.
- Retiring an alias closes its channel.

Open question: the inbox work also contains its own messaging, group chats and phone app shells, which overlap with what Roost takes from Quiet. Which one is the product needs deciding before either grows further.
