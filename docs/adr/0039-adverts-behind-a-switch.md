# ADR-0039: Adverts from Google, behind a switch

Status: Proposed · Date: 2026-12-29 · Related: PRD §14, [ADR-0013](0013-pwa-and-native-path.md) §4 (no third-party scripts), [ADR-0023](0023-error-tracking-alerts-and-privacy-notice.md) (privacy notice)

## Context

The owner has applied to Google AdSense for tengle.app and wants adverts ready for when Google approves it. UK law needs a player's consent before advertising cookies are set. Google's ad code can't run under our Content-Security-Policy, and Google [supports only one kind](https://support.google.com/adsense/answer/16283098): a secret ("nonce") made up for every page load.

## Decision

**1. Two places, both after the game.** Below the answers on round results, and last on the Daily summary. Never between levels of today's Daily, on a round screen, or in a player's first 3 rounds. One fixed size, 300 × 250, labelled "Advertisement".

**2. One switch.** `ADSENSE_SLOT`, the ad unit's number, set in Vercel. Not set means off: no script, no request to Google, the strict policy, and a privacy notice that says we show no adverts. Changing it needs a redeploy.

**3. The page and its policy change together** (`apps/web/middleware.ts`). When the switch is on, Vercel runs this for each page. It adds the slot number, which is the only thing the app looks at, and sends the policy with a fresh nonce. If it fails, the ordinary page goes out: strict policy, no adverts. So adverts can't be on without the policy that fits them.

**4. No yes, no adverts** (`src/lib/ads.ts`). Google's own message, which is on its list of certified ones, asks about cookies. The app requests an advert only after the message reports a yes to storing cookies, or that the rules don't apply where the player is. With a no, no answer, or no message published, there are none. Google would serve "limited ads" after a no; we don't ask for them. Settings and `/privacy` have a button to change the answer.

## Before switching it on

1. AdSense shows tengle.app as Ready.
2. In AdSense, publish the European message under Privacy & messaging, with a "Do not consent" button.
3. **Auto ads stay off.** The app is one page, so Google's script is still there in the next round, and automatic adverts could appear in it.
4. Create one display ad unit and put its number in `ADSENSE_SLOT`, in Vercel's Production settings.
5. Change `LEGAL_UPDATED`, and decide whether children are likely to play. If so, the ICO's Children's Code applies, and adverts should not be personalised.
6. After the redeploy, check on a real phone that the message shows, that a no gives no advert, and that nothing is blocked in the console. Google's script can't be tested before approval: our tests use a stand-in.

## Options considered

| Option                                                | Why not                                                                                       |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| List Google's addresses in the existing policy        | Google changes them and doesn't support it, so adverts would stop without warning             |
| Allow any script from any address, with no nonce      | Needs no middleware, but gives up our main protection against injected scripts                |
| Our own cookie pop-up                                 | Not on Google's certified list, so no personalised adverts, and one more thing to keep lawful |
| The switch on the API (`/features`), as first drafted | The page's policy comes from Vercel, so there would be two switches to keep in step           |

## Consequences

- With adverts on, pages aren't cached by Vercel, and each page load runs a function. With them off, the function still starts and returns at once.
- With adverts on, the policy allows images, frames, styles and connections from any https address, and `eval`. Scripts still need the nonce.
- The offline copy of the page keeps the nonce it was stored with. It is only used without a connection.
