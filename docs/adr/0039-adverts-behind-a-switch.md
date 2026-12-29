# ADR-0039: Adverts from Google, behind a switch

Status: Proposed · Date: 2026-12-29 · Related: PRD §14, [ADR-0013](0013-pwa-and-native-path.md) §4 (no third-party scripts), [ADR-0023](0023-error-tracking-alerts-and-privacy-notice.md) (privacy notice)

## Context

The owner has applied to Google AdSense for tengle.app and wants adverts ready for when Google approves it. UK law needs a player's consent before advertising cookies are set. Google's ad code can't run under our Content-Security-Policy, and Google [supports only one kind](https://support.google.com/adsense/answer/16283098): a secret ("nonce") made up for every page load.

Children are likely to play a trivia game, and we don't know anyone's age. The owner asked for that to be designed for (2026-12-29). The ICO's Children's Code then applies. It asks for [behavioural advertising off by default](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/childrens-information/childrens-code-guidance-and-resources/the-children-s-code-an-introduction-for-small-businesses), and lets a service that doesn't know ages give everyone a child's settings.

## Decision

**1. Two places, both after the game.** Below the answers on round results, and last on the Daily summary. Never between levels of today's Daily, on a round screen, or in a player's first 3 rounds. One fixed size, 300 × 250, labelled "Advertisement".

**2. One switch.** `ADSENSE_SLOT`, the ad unit's number, set in Vercel. Not set means off: no script, no request to Google, the strict policy, and a privacy notice that says we show no adverts. Changing it needs a redeploy.

**3. The page and its policy change together** (`apps/web/middleware.ts`). When the switch is on, Vercel runs this for each page. It adds the slot number, which is the only thing the app looks at, and sends the policy with a fresh nonce. If it fails, the ordinary page goes out: strict policy, no adverts. So adverts can't be on without the policy that fits them.

**4. Everyone gets a child's adverts** (`src/lib/ads.ts`). Every request carries Google's [age tag set to child](https://support.google.com/adsense/answer/3248194), which turns off personalised adverts, remarketing and other companies' trackers, and also asks for non-personalised adverts. There is no age question: people can answer it falsely, and it would mean holding more data about children.

**5. Our own question, in the slot** (`AdSlot`). Cookies still need a yes. The question is short, sits where the advert would go, and covers nothing. "No adverts" and "Show adverts" look the same, and it asks under-13s to fetch a parent or guardian. Nothing from Google loads before a yes. A no is kept and not asked again. Settings and `/privacy` have a switch, and turning it off removes Google's cookies from our address.

## Before switching it on

1. AdSense shows tengle.app as Ready.
2. In AdSense, leave the European message under Privacy & messaging unpublished: it would ask children about personalised adverts from many companies. Under Blocking controls, block gambling, alcohol, dating, weight loss and other categories unfit for children.
3. **Auto ads stay off.** The app is one page, so Google's script is still there in the next round, and automatic adverts could appear in it.
4. Create one display ad unit and put its number in `ADSENSE_SLOT`, in Vercel's Production settings.
5. Change `LEGAL_UPDATED`, and write the data protection impact assessment the Children's Code requires.
6. After the redeploy, check on a real phone that a no loads nothing from Google, that a yes shows an advert, and that nothing is blocked in the console. Google's script can't be tested before approval: our tests use a stand-in.

## Options considered

| Option                                                | Why not                                                                                                               |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| List Google's addresses in the existing policy        | Google changes them and doesn't support it, so adverts would stop without warning                                     |
| Allow any script from any address, with no nonce      | Needs no middleware, but gives up our main protection against injected scripts                                        |
| Google's own cookie message                           | Certified, which only personalised adverts need. It covers many advertising companies, and isn't written for children |
| Personalised adverts for adults                       | Earns more, but needs a reliable age check first                                                                      |
| The switch on the API (`/features`), as first drafted | The page's policy comes from Vercel, so there would be two switches to keep in step                                   |

## Consequences

- Adverts earn less: they aren't personalised, and only players who say yes see them.
- An under-13 can press yes without asking a parent. The child settings limit what that shares.
- With adverts on, pages aren't cached by Vercel, and each page load runs a function. With them off, the function still starts and returns at once.
- With adverts on, the policy allows images, frames, styles and connections from any https address, and `eval`. Scripts still need the nonce.
- The offline copy of the page keeps the nonce it was stored with. It is only used without a connection.
