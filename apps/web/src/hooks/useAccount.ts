import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import type { Features, NameLeague } from '@t10/contracts'
import type { AccountView } from '../data/views/types'
import { countVisit } from '../lib/usage'
import { useApp } from './useApp'
import { useOnline } from './useOnline'

/** Who is signed in and what the server offers, shared by the header and the pages (ADR-0019). */
export interface AccountState {
  /** Null while loading, or when it couldn't be loaded. */
  account: AccountView | null
  /** The last try to load `account` got no answer. */
  failed?: boolean
  /** Null while loading. */
  features: Features | null
  /** Shows a new name everywhere at once, after a save. */
  setName: (name: string, league: NameLeague) => void
}

const NONE: AccountState = { account: null, features: null, setName: () => {} }

export const AccountContext = createContext<AccountState>(NONE)

export const useAccount = () => useContext(AccountContext)

/**
 * Loads the state for the shell to provide. Sign-in and sign-out reload the page, so once is enough, except that an
 * app opened offline loads it when the connection is back.
 */
export function useAccountState(): AccountState {
  const { views } = useApp()
  const online = useOnline()
  const [features, setFeatures] = useState<Features | null>(null)
  const [account, setAccount] = useState<AccountView | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!online) return
    let cancelled = false
    void views.features().then((f) => {
      if (!cancelled) setFeatures(f)
    })
    views.account().then(
      (a) => {
        countVisit(a.kind !== 'none')
        if (cancelled) return
        setAccount(a)
        setFailed(false)
      },
      () => {
        if (!cancelled) setFailed(true)
      },
    )
    return () => {
      cancelled = true
    }
  }, [views, online])
  const setName = useCallback(
    (name: string, league: NameLeague) =>
      setAccount((a) => (a ? { ...a, [league === 'main' ? 'name' : 'privateName']: name } : a)),
    [],
  )
  return { account, failed, features, setName }
}
