/**
 * Roost: the Nido link section of a profile (docs/roost/DESIGN-NOTES.md, section 2).
 *
 * Every viewer checks a shared link for themselves: the statement must name this member, this
 * community and the member's current Roost key, the account's Nido page must have signed it, and
 * the signing passkey must be one of the account's signers on testnet now.
 */

import React, { FC, useEffect, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import {
  encodeNidoLinkStatement,
  newNidoLinkStatement,
  parseNidoLinkStatement,
  type NidoLinkExpectation,
} from '@quiet/common'
import { communities, users } from '@quiet/state-manager'
import type { NidoLinkProof, UserProfile } from '@quiet/types'

import { checkNidoLink, cancelNidoSign, clearNidoLinkCache, signWithNido } from '../../nidoLink'
import { NidoLinkSectionView, type NidoLinkFlow, type NidoLinkSummary } from './NidoLinkSection.view'

/** Statuses for a link, checked in the background and kept current. */
export function useNidoLinkSummary(
  proof: NidoLinkProof | null | undefined,
  expected: NidoLinkExpectation | null
): NidoLinkSummary | null {
  const [summary, setSummary] = useState<NidoLinkSummary | null>(null)
  const key = proof && expected ? JSON.stringify([proof, expected]) : ''

  useEffect(() => {
    if (!proof || !expected) {
      setSummary(null)
      return
    }
    const parsed = parseNidoLinkStatement(proof.statement)
    if (parsed.ok === false) {
      setSummary({ account: '', state: 'invalid', reason: parsed.error })
      return
    }
    let live = true
    setSummary({ account: parsed.statement.account, expiresAt: parsed.statement.expiresAt, state: 'checking' })
    checkNidoLink(proof, expected)
      .then(status => {
        if (!live) return
        setSummary({
          account: status.account ?? parsed.statement.account,
          expiresAt: status.expiresAt,
          state: status.state,
          reason: status.reason,
        })
      })
      .catch(() => {
        if (live)
          setSummary({ account: parsed.statement.account, state: 'unchecked', reason: 'Could not check the link' })
      })
    return () => {
      live = false
    }
  }, [key])

  return summary
}

export interface NidoLinkSectionProps {
  userProfile?: UserProfile
  isMyProfile: boolean
}

export const NidoLinkSection: FC<NidoLinkSectionProps> = ({ userProfile, isMyProfile }) => {
  const dispatch = useDispatch()
  const userId = userProfile?.userId ?? ''
  const user = useSelector((state: Parameters<ReturnType<typeof users.selectors.getUserById>>[0]) =>
    userId ? users.selectors.getUserById(userId)(state) : null
  )
  const community = useSelector(communities.selectors.currentCommunity)
  const teamId = community?.teamId
  const memberKey = user?.signingPublicKey

  const expected: NidoLinkExpectation | null =
    userId && teamId ? { member: userId, community: teamId, memberKey } : null
  const link = useNidoLinkSummary(userProfile?.nidoLink, expected)

  const [flow, setFlow] = useState<NidoLinkFlow>({ step: 'idle' })
  const [pending, setPending] = useState<NidoLinkProof | null>(null)
  const [error, setError] = useState<string | null>(null)
  const pendingSummary = useNidoLinkSummary(pending, expected)

  useEffect(() => {
    if (flow.step === 'review' && pendingSummary && pendingSummary !== flow.link) {
      setFlow({ step: 'review', link: pendingSummary })
    }
  }, [pendingSummary])

  if (!userProfile) return null

  const sign = async (account: string) => {
    if (!teamId || !memberKey) return
    setError(null)
    let statement: string
    try {
      statement = encodeNidoLinkStatement(
        newNidoLinkStatement({ account, community: teamId, member: userId, memberKey, now: new Date() })
      )
    } catch (e) {
      setError(
        account.startsWith('C') ? (e as Error).message : 'Enter the address of a Nido account. It starts with C.'
      )
      return
    }
    setFlow({ step: 'signing', account })
    let result
    try {
      result = await signWithNido(account, statement)
    } catch (e) {
      setFlow({ step: 'entering' })
      setError(`Could not open Nido: ${(e as Error).message}`)
      return
    }
    if (result.status === 'cancelled') {
      setFlow({ step: 'entering' })
      return
    }
    if (result.status === 'error') {
      setFlow({ step: 'entering' })
      setError(result.error)
      return
    }
    const proof: NidoLinkProof = { version: 1, statement, signedMessage: result.signedMessage }
    setPending(proof)
    setFlow({ step: 'review', link: { account, state: 'checking' } })
  }

  const save = (nidoLink: NidoLinkProof | null) => {
    setFlow({ step: 'saving' })
    setError(null)
    dispatch(
      users.actions.saveNidoLink({
        nidoLink,
        onDone: err => {
          clearNidoLinkCache()
          setFlow({ step: 'idle' })
          setPending(null)
          if (err) setError(err)
        },
      })
    )
  }

  const cancel = () => {
    if (flow.step === 'signing') void cancelNidoSign()
    setPending(null)
    setError(null)
    setFlow(flow.step === 'signing' ? { step: 'entering' } : { step: 'idle' })
  }

  return (
    <NidoLinkSectionView
      link={userProfile.nidoLink ? link : null}
      isMyProfile={isMyProfile}
      flow={flow}
      error={error}
      unavailableReason={
        isMyProfile && (!teamId || !memberKey)
          ? 'Your Roost key is not available yet. Try again in a moment.'
          : undefined
      }
      onStart={() => {
        setError(null)
        setFlow({ step: 'entering' })
      }}
      onSign={account => void sign(account)}
      onCancel={cancel}
      onShare={() => pending && save(pending)}
      onRemove={() => save(null)}
    />
  )
}

export default NidoLinkSection
