import { ads, adUnit } from '../lib/ads'
import { Button } from './Button'

/** Opens Google's cookie message again. Nothing while adverts are switched off. */
export function AdChoices() {
  if (!adUnit()) return null
  return (
    <Button variant="secondary" onClick={() => ads.askAgain()}>
      Change ad cookie choices
    </Button>
  )
}
