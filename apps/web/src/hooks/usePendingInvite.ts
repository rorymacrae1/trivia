import { useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { inviteUrl } from '../lib/leagueInvite'
import { useAccount } from './useAccount'
import { useApp } from './useApp'

/**
 * Someone who opened an invite as a guest signs in and lands on the league page, so this takes them on to the invite
 * (ADR-0040). Once: the invite is forgotten as it is used.
 */
export function usePendingInvite() {
  const { progress } = useApp()
  const signedIn = useAccount().account?.kind === 'registered'
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const query = params.toString()
  useEffect(() => {
    if (!signedIn) return
    let live = true
    void progress.getLeagueInvite().then(async (code) => {
      if (code === null || !live) return
      await progress.saveLeagueInvite(null)
      // With the query, which says how signing in went.
      void navigate({ ...inviteUrl(code), search: query }, { replace: true })
    })
    return () => {
      live = false
    }
  }, [signedIn, progress, navigate, query])
}
