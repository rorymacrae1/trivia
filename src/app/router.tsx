import { createBrowserRouter, Outlet, ScrollRestoration, type RouteObject } from 'react-router'
import { AppShell } from './AppShell'
import { FocusShell } from './FocusShell'
import { Home } from '../screens/Home/Home'
import { Daily } from '../screens/Daily/Daily'
import { UnlimitedSetup } from '../screens/UnlimitedSetup/UnlimitedSetup'
import { RoundIntro } from '../screens/RoundIntro/RoundIntro'
import { Gameplay } from '../screens/Gameplay/Gameplay'
import { RoundResults } from '../screens/RoundResults/RoundResults'
import { DailySummary } from '../screens/DailySummary/DailySummary'
import { Stats } from '../screens/Stats/Stats'
import { HowToPlay } from '../screens/HowToPlay/HowToPlay'
import { NotFound } from '../screens/NotFound/NotFound'
import { FeedbackPreview } from '../screens/AnswerFeedback/FeedbackPreview'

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

export const router = createBrowserRouter([
  {
    element: <Root />,
    children: [
      {
        element: <AppShell />,
        children: [
          { index: true, element: <Home /> },
          { path: 'daily', element: <Daily /> },
          { path: 'unlimited', element: <UnlimitedSetup /> },
          { path: 'play/:roundId/results', element: <RoundResults /> },
          { path: 'daily/:date/summary', element: <DailySummary /> },
          { path: 'stats', element: <Stats /> },
          { path: 'how-to-play', element: <HowToPlay /> },
          ...devRoutes,
          { path: '*', element: <NotFound /> },
        ],
      },
      {
        element: <FocusShell />,
        children: [
          { path: 'play/:roundId/intro', element: <RoundIntro /> },
          { path: 'play/:roundId', element: <Gameplay /> },
        ],
      },
    ],
  },
])
