import { useAdChoice } from '../hooks/useAdChoice'
import { adChoice, adUnit } from '../lib/ads'
import { CheckRow } from './CheckRow'

/** Lets the player change their mind about adverts (ADR-0039). Nothing while adverts are switched off. */
export function AdSwitch() {
  const choice = useAdChoice()
  if (!adUnit()) return null
  return (
    <CheckRow checked={choice === 'yes'} onChange={(on) => adChoice.set(on ? 'yes' : 'no')}>
      Show adverts, which use cookies
    </CheckRow>
  )
}
