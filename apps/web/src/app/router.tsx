import { createBrowserRouter, Outlet, ScrollRestoration, type RouteObject } from 'react-router'
import { AppShell } from './AppShell'
import { FocusShell } from './FocusShell'
import { Home } from '../screens/Home/Home'
import { Daily } from '../screens/Daily/Daily'
import { RoundIntro } from '../screens/RoundIntro/RoundIntro'
import { NotFound } from '../screens/NotFound/NotFound'
import { RouteError } from '../screens/RouteError/RouteError'
import { RouteFallback } from './RouteFallback'
import { FeedbackPreview } from '../screens/AnswerFeedback/FeedbackPreview'

/**
 * The results screens are fetched while the round is on screen, so finishing it never waits on the network. A tab
 * left open across a deploy asks for chunk hashes that no longer exist; fetched early, the results are already in
 * memory when the player presses "See results". Failures are ignored here: the route retries and shows RouteError.
 */
const preloadResults = () => {
  void import('../screens/RoundResults/RoundResults').catch(() => {})
  void import('../screens/DailySummary/DailySummary').catch(() => {})
}
const Gameplay = async () => {
  preloadResults()
  return { Component: (await import('../screens/Gameplay/Gameplay')).Gameplay }
}
const RoundResults = async () => ({
  Component: (await import('../screens/RoundResults/RoundResults')).RoundResults,
})
const DailySummary = async () => ({
  Component: (await import('../screens/DailySummary/DailySummary')).DailySummary,
})
const Stats = async () => ({ Component: (await import('../screens/Stats/Stats')).Stats })
const Achievements = async () => ({
  Component: (await import('../screens/Achievements/Achievements')).Achievements,
})
const League = async () => ({ Component: (await import('../screens/League/League')).League })
const PrivateLeagues = async () => ({
  Component: (await import('../screens/PrivateLeagues/PrivateLeagues')).PrivateLeagues,
})
const PrivateLeague = async () => ({
  Component: (await import('../screens/PrivateLeague/PrivateLeague')).PrivateLeague,
})
const LeagueInvite = async () => ({
  Component: (await import('../screens/LeagueInvite/LeagueInvite')).LeagueInvite,
})
const HowToPlay = async () => ({
  Component: (await import('../screens/HowToPlay/HowToPlay')).HowToPlay,
})
const Settings = async () => ({
  Component: (await import('../screens/Settings/Settings')).Settings,
})
const Faqs = async () => ({ Component: (await import('../screens/Faqs/Faqs')).Faqs })
const Privacy = async () => ({ Component: (await import('../screens/Legal/Privacy')).Privacy })
const Terms = async () => ({ Component: (await import('../screens/Legal/Terms')).Terms })
const ReportProblem = async () => ({
  Component: (await import('../screens/ReportProblem/ReportProblem')).ReportProblem,
})
const PlayMore = async () => ({
  Component: (await import('../screens/PlayMore/PlayMore')).PlayMore,
})
const Beat = async () => ({ Component: (await import('../screens/Beat/Beat')).Beat })
const BeatAgain = async () => ({ Component: (await import('../screens/Beat/Beat')).BeatAgain })
const UnlimitedSetup = async () => ({
  Component: (await import('../screens/UnlimitedSetup/UnlimitedSetup')).UnlimitedSetup,
})

function Root() {
  return (
    <>
      <Outlet />
      <ScrollRestoration />
    </>
  )
}

const devRoutes: RouteObject[] = import.meta.env.DEV
  ? [{ path: 'dev/feedback', element: <FeedbackPreview /> }]
  : []

/**
 * Routes are wrapped in a pathless layout whose `errorElement` catches a failed lazy chunk or a render error, so
 * the shell (navigation, or the focus layout) stays around the message instead of the router's default page.
 */
export const appRoutes: RouteObject[] = [
  {
    element: <Root />,
    HydrateFallback: RouteFallback,
    children: [
      {
        element: <AppShell />,
        children: [
          {
            errorElement: <RouteError />,
            children: [
              { index: true, element: <Home /> },
              { path: 'daily', element: <Daily /> },
              { path: 'play-more', lazy: PlayMore },
              { path: 'unlimited', lazy: UnlimitedSetup },
              { path: 'play/:roundId/results', lazy: RoundResults },
              { path: 'play/:roundId/results/:startedAt', lazy: RoundResults },
              { path: 'daily/:date/summary', lazy: DailySummary },
              { path: 'beat', lazy: BeatAgain },
              { path: 'beat/:date/:scores/:points?', lazy: Beat },
              { path: 'stats', lazy: Stats },
              { path: 'achievements', lazy: Achievements },
              { path: 'league', lazy: League },
              { path: 'league/private', lazy: PrivateLeagues },
              { path: 'league/private/:leagueId', lazy: PrivateLeague },
              { path: 'league/invite', lazy: LeagueInvite },
              { path: 'how-to-play', lazy: HowToPlay },
              { path: 'settings', lazy: Settings },
              { path: 'faqs', lazy: Faqs },
              { path: 'report', lazy: ReportProblem },
              { path: 'privacy', lazy: Privacy },
              { path: 'terms', lazy: Terms },
              ...devRoutes,
              { path: '*', element: <NotFound /> },
            ],
          },
        ],
      },
      {
        element: <FocusShell />,
        children: [
          {
            errorElement: <RouteError />,
            children: [
              { path: 'play/:roundId/intro', element: <RoundIntro /> },
              { path: 'play/:roundId', lazy: Gameplay },
            ],
          },
        ],
      },
    ],
  },
]

export const router = createBrowserRouter(appRoutes)
