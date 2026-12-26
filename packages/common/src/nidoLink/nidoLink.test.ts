import type { NidoLinkProof } from '@quiet/types'
import { isContractAddress } from './strkey'
import { nidoAccountOrigin, nidoSignMessageUrl, parseNidoSignReturn } from './urls'
import {
  encodeNidoLinkStatement,
  newNidoLinkStatement,
  parseNidoLinkStatement,
  type NidoLinkStatement,
} from './statement'
import { decodeNidoSignedMessage, checkNidoAssertion, bytesToHex } from './assertion'
import { nidoAccountSigners, type NidoAccountSigner } from './signers'
import { evaluateNidoLink } from './verify'
import { createFakePasskey, type FakePasskey } from './testFixtures'

// Real testnet addresses: a Nido account, Perch's WebAuthn verifier and Nido's factory.
const ACCOUNT = 'CAGALOON5ZYTLME3JILV4YNXEESSG3MIEOTGECAGRIVUAV6UNAUXDGH7'
const VERIFIER = 'CB5OHHMFCANLWLHXROFNUA2EBOBR6VCBIIT7YNQD6DM4TFVGBGEFFHTS'
const FACTORY = 'CCSQ6JH36KIIZ7IS6X5DK5OSPE6INPEUC7RI35FNNZ4JKVAGXQSG7REQ'
// The address Nido's own urls.test.ts uses.
const NIDO_TEST_ACCOUNT = 'CCV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XMCW'

const NOW = new Date('2026-12-25T12:00:00Z')
const COMMUNITY = 'team-7f3a'
const MEMBER = 'user-42'
const MEMBER_KEY = '3Ld8VqgXwYQhGcuJ1Tgk9ZyKPS4mvvHTu2fXyRZbu7GN'

describe('isContractAddress', () => {
  it('accepts real contract addresses', () => {
    for (const a of [ACCOUNT, VERIFIER, FACTORY, NIDO_TEST_ACCOUNT]) expect(isContractAddress(a)).toBe(true)
  })

  it('refuses a bad checksum, other key types, lowercase and wrong lengths', () => {
    expect(isContractAddress(ACCOUNT.slice(0, -1) + (ACCOUNT.endsWith('7') ? '6' : '7'))).toBe(false)
    expect(isContractAddress('GAMPJROHOAW662FINQ4XQOY2ULX5IEGYXCI4SMZYE75EHQBR6PSTJG3M')).toBe(false)
    expect(isContractAddress(ACCOUNT.toLowerCase())).toBe(false)
    expect(isContractAddress(ACCOUNT.slice(0, 55))).toBe(false)
    expect(isContractAddress('')).toBe(false)
  })
})

describe('Nido URLs', () => {
  it('builds account origins as Nido does', () => {
    expect(nidoAccountOrigin('nido.example.xyz', NIDO_TEST_ACCOUNT)).toBe(
      `https://${NIDO_TEST_ACCOUNT.toLowerCase()}.nido.example.xyz`
    )
    expect(nidoAccountOrigin('34.mysoroban.xyz', NIDO_TEST_ACCOUNT)).toBe(
      `https://${NIDO_TEST_ACCOUNT.toLowerCase()}--34.mysoroban.xyz`
    )
    expect(nidoAccountOrigin('pr-34.mysoroban.xyz', NIDO_TEST_ACCOUNT)).toBe(
      `https://${NIDO_TEST_ACCOUNT.toLowerCase()}--34.mysoroban.xyz`
    )
    expect(nidoAccountOrigin('http://7.localhost', NIDO_TEST_ACCOUNT)).toBe(
      `http://${NIDO_TEST_ACCOUNT.toLowerCase()}--7.localhost`
    )
    expect(() => nidoAccountOrigin('nido.fyi', 'not-a-contract')).toThrow()
  })

  it('builds the message-signing URL with kind, message, dapp and return', () => {
    const u = new URL(
      nidoSignMessageUrl({
        base: 'https://nido.fyi',
        account: ACCOUNT,
        message: 'hello\nworld',
        dappOrigin: 'http://127.0.0.1:5000',
        returnUrl: 'http://127.0.0.1:5000/nido/return?state=abc',
      })
    )
    expect(u.origin).toBe(`https://${ACCOUNT.toLowerCase()}.nido.fyi`)
    expect(u.pathname).toBe('/sign/')
    expect(u.searchParams.get('kind')).toBe('message')
    expect(u.searchParams.get('message')).toBe('hello\nworld')
    expect(u.searchParams.get('dapp')).toBe('http://127.0.0.1:5000')
    expect(u.searchParams.get('return')).toBe('http://127.0.0.1:5000/nido/return?state=abc')
  })

  it('reads what Nido appends to the return URL', () => {
    expect(parseNidoSignReturn('?state=a&nido_signed=abc&kind=message')).toEqual({
      status: 'signed',
      signedMessage: 'abc',
    })
    expect(parseNidoSignReturn('?nido_sign=cancelled')).toEqual({ status: 'cancelled' })
    expect(parseNidoSignReturn('?nido_sign=error&nido_error=nope')).toEqual({ status: 'error', error: 'nope' })
    expect(parseNidoSignReturn('?nido_signed=abc&kind=tx')).toMatchObject({ status: 'error' })
    expect(parseNidoSignReturn('?state=a')).toBeNull()
  })
})

const statementFor = (overrides: Partial<NidoLinkStatement> = {}): NidoLinkStatement => ({
  ...newNidoLinkStatement({ account: ACCOUNT, community: COMMUNITY, member: MEMBER, memberKey: MEMBER_KEY, now: NOW }),
  ...overrides,
})

describe('link statement', () => {
  it('has a fixed canonical encoding', () => {
    expect(encodeNidoLinkStatement(statementFor())).toBe(
      [
        'Roost account link (v1)',
        "Links a Roost community member to this Nido account. Community members check it against the account's current signers.",
        'network: testnet',
        `account: ${ACCOUNT}`,
        `community: ${COMMUNITY}`,
        `member: ${MEMBER}`,
        `member-key: ${MEMBER_KEY}`,
        'issued: 2026-12-25T12:00:00Z',
        'expires: 2027-03-25T12:00:00Z',
      ].join('\n')
    )
  })

  it('round-trips', () => {
    const text = encodeNidoLinkStatement(statementFor())
    const parsed = parseNidoLinkStatement(text)
    expect(parsed.ok).toBe(true)
    if (parsed.ok === true) expect(encodeNidoLinkStatement(parsed.statement)).toBe(text)
  })

  it('rounds the issue time down to the second', () => {
    const s = newNidoLinkStatement({
      account: ACCOUNT,
      community: COMMUNITY,
      member: MEMBER,
      memberKey: MEMBER_KEY,
      now: new Date('2026-12-25T12:00:00.987Z'),
    })
    expect(s.issuedAt.toISOString()).toBe('2026-12-25T12:00:00.000Z')
  })

  it('refuses anything that is not canonical', () => {
    const text = encodeNidoLinkStatement(statementFor())
    const variants = [
      text + '\n',
      text.replace(/\n/g, '\r\n'),
      text.replace('Roost account link (v1)', 'Roost account link (v2)'),
      text.replace('issued: 2026-12-25T12:00:00Z', 'issued: 2026-12-25T12:00:00.000Z'),
      text.replace('network: testnet', 'network: mainnet'),
      text.replace(`member: ${MEMBER}`, `member:  ${MEMBER}`),
      text.replace(`community: ${COMMUNITY}\nmember: ${MEMBER}`, `member: ${MEMBER}\ncommunity: ${COMMUNITY}`),
      text.replace(`account: ${ACCOUNT}`, `account: ${ACCOUNT.toLowerCase()}`),
      'Nido ownership proof (v1):\n' + text,
    ]
    for (const v of variants) expect(parseNidoLinkStatement(v).ok).toBe(false)
  })

  it('refuses lifetimes that are negative or longer than a year', () => {
    expect(() => encodeNidoLinkStatement(statementFor({ expiresAt: new Date('2026-12-25T11:00:00Z') }))).toThrow()
    expect(() => encodeNidoLinkStatement(statementFor({ expiresAt: new Date('2028-01-01T00:00:00Z') }))).toThrow()
  })

  it('refuses field values that could break the line format', () => {
    expect(() => encodeNidoLinkStatement(statementFor({ member: 'a b' }))).toThrow()
    expect(() => encodeNidoLinkStatement(statementFor({ community: 'a\nexpires: 2099-01-01T00:00:00Z' }))).toThrow()
  })
})

describe('account signers', () => {
  // The shape of a real testnet account's configuration(), decoded with scValToNative.
  const key = (fill: number, len = 65) => Buffer.alloc(len, fill)
  const configuration = {
    revision: 2n,
    rules: [
      {
        id: 0,
        name: 'admin',
        recovery: false,
        context_type: ['Default'],
        valid_until: null,
        signers: [
          ['External', VERIFIER, key(1)],
          ['External', 'CACOWV5F3DGV2GLGSS2HFV66WFLCHG3Z26X2EAWGV4JVEDDLKZ267I2J', key(2, 32)],
        ],
      },
      {
        id: 1,
        name: 'session',
        recovery: false,
        context_type: ['CallContract', FACTORY],
        valid_until: null,
        signers: [['Delegated', 'GAMPJROHOAW662FINQ4XQOY2ULX5IEGYXCI4SMZYE75EHQBR6PSTJG3M']],
      },
      {
        id: 2,
        name: 'dapp-key',
        recovery: false,
        context_type: ['CallContract', FACTORY],
        valid_until: null,
        signers: [['External', VERIFIER, key(3)]],
      },
      {
        id: 3,
        name: 'recovery',
        recovery: true,
        context_type: ['Default'],
        valid_until: null,
        signers: [['External', VERIFIER, key(4)]],
      },
      {
        id: 4,
        name: 'admin-self',
        recovery: false,
        context_type: ['CallContract', ACCOUNT],
        valid_until: 2000,
        signers: [['External', VERIFIER, key(5)]],
      },
      {
        id: 5,
        name: 'old',
        recovery: false,
        context_type: ['Default'],
        valid_until: 999,
        signers: [['External', VERIFIER, key(6)]],
      },
    ],
  }

  it('keeps only external signers of live rules that govern the whole account', () => {
    const signers = nidoAccountSigners(configuration, ACCOUNT, 1000)
    expect(signers.map(s => [s.ruleId, s.publicKeyHex.slice(0, 2)])).toEqual([
      [0, '01'],
      [0, '02'],
      [4, '05'],
    ])
    expect(signers[0].verifier).toBe(VERIFIER)
  })

  it('drops a rule once its valid_until ledger has passed', () => {
    expect(nidoAccountSigners(configuration, ACCOUNT, 2000).map(s => s.ruleId)).toEqual([0, 0])
  })

  it('throws on a configuration without rules', () => {
    expect(() => nidoAccountSigners({}, ACCOUNT, 1)).toThrow()
  })
})

describe('evaluateNidoLink', () => {
  let passkey: FakePasskey
  let signerHex: string
  beforeAll(async () => {
    passkey = await createFakePasskey()
    signerHex = bytesToHex(passkey.publicKey)
  })

  const expected = { member: MEMBER, community: COMMUNITY, memberKey: MEMBER_KEY }
  const signerList = (): NidoAccountSigner[] => [
    { ruleId: 0, ruleName: 'admin', verifier: VERIFIER, publicKeyHex: signerHex },
  ]
  const readSigners = async () => signerList()

  async function proofFor(statement = statementFor(), sign?: (m: string) => Promise<string>): Promise<NidoLinkProof> {
    const text = encodeNidoLinkStatement(statement)
    return { version: 1, statement: text, signedMessage: await (sign ?? (m => passkey.signMessage(m, ACCOUNT)))(text) }
  }

  it('verifies a genuine, current link', async () => {
    const status = await evaluateNidoLink(await proofFor(), expected, { now: NOW, readSigners })
    expect(status).toMatchObject({ state: 'verified', account: ACCOUNT })
  })

  it('accepts the test.nido.fyi deployment too', async () => {
    const other = await createFakePasskey('test.nido.fyi')
    const proof = await proofFor(undefined, m => other.signMessage(m, ACCOUNT))
    const status = await evaluateNidoLink(proof, expected, {
      now: NOW,
      readSigners: async () => [
        { ruleId: 0, ruleName: 'admin', verifier: VERIFIER, publicKeyHex: bytesToHex(other.publicKey) },
      ],
    })
    expect(status.state).toBe('verified')
  })

  it('reports expiry', async () => {
    const status = await evaluateNidoLink(await proofFor(), expected, {
      now: new Date('2027-03-25T12:00:00Z'),
      readSigners,
    })
    expect(status.state).toBe('expired')
  })

  it('is no longer valid once the passkey stops being a signer', async () => {
    const status = await evaluateNidoLink(await proofFor(), expected, { now: NOW, readSigners: async () => [] })
    expect(status.state).toBe('no-longer-valid')
  })

  it('is no longer valid when the account is gone', async () => {
    const status = await evaluateNidoLink(await proofFor(), expected, { now: NOW, readSigners: async () => null })
    expect(status.state).toBe('no-longer-valid')
  })

  it("is no longer valid when the member's Roost key changed", async () => {
    const status = await evaluateNidoLink(
      await proofFor(),
      { ...expected, memberKey: 'AnotherKey111' },
      { now: NOW, readSigners }
    )
    expect(status.state).toBe('no-longer-valid')
  })

  it('stays unchecked when testnet cannot be reached or the member key is unknown', async () => {
    const offline = await evaluateNidoLink(await proofFor(), expected, {
      now: NOW,
      readSigners: async () => {
        throw new Error('offline')
      },
    })
    expect(offline.state).toBe('unchecked')
    const noKey = await evaluateNidoLink(
      await proofFor(),
      { member: MEMBER, community: COMMUNITY },
      { now: NOW, readSigners }
    )
    expect(noKey.state).toBe('unchecked')
  })

  it('is invalid for another member or another community', async () => {
    const proof = await proofFor()
    expect((await evaluateNidoLink(proof, { ...expected, member: 'user-1' }, { now: NOW, readSigners })).state).toBe(
      'invalid'
    )
    expect(
      (await evaluateNidoLink(proof, { ...expected, community: 'team-other' }, { now: NOW, readSigners })).state
    ).toBe('invalid')
  })

  it('is invalid when the statement was changed after signing', async () => {
    const proof = await proofFor()
    const later = encodeNidoLinkStatement(statementFor({ expiresAt: new Date('2027-12-01T00:00:00Z') }))
    const status = await evaluateNidoLink({ ...proof, statement: later }, expected, { now: NOW, readSigners })
    expect(status).toMatchObject({ state: 'invalid', reason: 'The signature is for a different message' })
  })

  it('is invalid when signed on some other site or for another account', async () => {
    const elsewhere = await proofFor(undefined, m =>
      passkey.signMessage(m, ACCOUNT, { origin: 'https://evil.example' })
    )
    expect((await evaluateNidoLink(elsewhere, expected, { now: NOW, readSigners })).state).toBe('invalid')
    const otherAccount = await proofFor(undefined, m => passkey.signMessage(m, FACTORY))
    expect((await evaluateNidoLink(otherAccount, expected, { now: NOW, readSigners })).state).toBe('invalid')
    const wrongRp = await proofFor(undefined, m => passkey.signMessage(m, ACCOUNT, { rpId: 'nido.fyi' }))
    expect((await evaluateNidoLink(wrongRp, expected, { now: NOW, readSigners })).state).toBe('invalid')
  })

  it('is invalid without user verification', async () => {
    const proof = await proofFor(undefined, m => passkey.signMessage(m, ACCOUNT, { flags: 0x01 }))
    expect((await evaluateNidoLink(proof, expected, { now: NOW, readSigners })).state).toBe('invalid')
  })

  it('is invalid when the signature does not match the key', async () => {
    const proof = await proofFor()
    const envelope = JSON.parse(Buffer.from(proof.signedMessage, 'base64url').toString('utf8'))
    envelope.signature = envelope.signature.slice(0, -2) + (envelope.signature.endsWith('00') ? '01' : '00')
    const tampered = Buffer.from(JSON.stringify(envelope)).toString('base64url')
    const status = await evaluateNidoLink({ ...proof, signedMessage: tampered }, expected, { now: NOW, readSigners })
    expect(status).toMatchObject({ state: 'invalid', reason: 'The signature does not match the key' })
  })

  it('is invalid for garbage', async () => {
    const proof = await proofFor()
    for (const bad of [
      { ...proof, signedMessage: 'not base64 !' },
      { ...proof, statement: 'hello' },
      { ...proof, version: 2 as unknown as 1 },
    ]) {
      expect((await evaluateNidoLink(bad, expected, { now: NOW, readSigners })).state).toBe('invalid')
    }
  })

  it('refuses a statement dated in the future', async () => {
    const proof = await proofFor(
      statementFor({ issuedAt: new Date('2026-12-26T12:00:00Z'), expiresAt: new Date('2027-01-26T12:00:00Z') })
    )
    expect((await evaluateNidoLink(proof, expected, { now: NOW, readSigners })).state).toBe('invalid')
  })
})

describe('decodeNidoSignedMessage', () => {
  it('reads the envelope Nido returns and checks it', async () => {
    const passkey = await createFakePasskey()
    const message = encodeNidoLinkStatement(statementFor())
    const assertion = decodeNidoSignedMessage(await passkey.signMessage(message, ACCOUNT))
    expect(bytesToHex(assertion.publicKey)).toBe(bytesToHex(passkey.publicKey))
    expect(assertion.signature).toHaveLength(64)
    expect(await checkNidoAssertion(assertion, { message, account: ACCOUNT, walletHosts: ['nido.fyi'] })).toEqual({
      ok: true,
    })
  })
})
