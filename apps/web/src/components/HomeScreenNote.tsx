import { useAccount } from '../hooks/useAccount'

/**
 * iPhone and iPad keep a Home Screen app's cookies apart from Safari's, so it opens as a new player. Only signing in
 * to both carries a streak over. Nothing without sign-in on the server.
 */
export function HomeScreenNote() {
  const { account, features } = useAccount()
  if (!features?.signIn.length) return null
  return account?.kind === 'registered' ? (
    <>It opens signed out, so sign in there the same way to carry on.</>
  ) : (
    <>It doesn't share your progress with Safari. To keep your streak, sign in here, then there.</>
  )
}
