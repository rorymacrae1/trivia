import './app/zodConfig'
import './app/arrival'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import { Analytics } from '@vercel/analytics/react'
import { beforeSend } from './app/analytics'
import { reportError, watchWindow } from './app/errorTracking'
import { takeOpening } from './app/opening'
import { OpeningScreen } from './app/OpeningScreen'
import { router } from './app/router'
import { registerServiceWorker } from './lib/appUpdate'
import { connection } from './lib/connection'
import { watchInstall } from './lib/install'
import './styles/fonts.css'
import './styles/tokens.css'
import './styles/global.css'

watchWindow()
watchInstall()
registerServiceWorker()

// A deploy replaces the hashed chunks, so a tab opened before it can fail to load one. Reload once to pick up
// the new index.html; the sessionStorage flag stops a reload loop if the chunk is really missing, and then the
// route's error page (RouteError) shows. The event is not cancelled, so the route sees the real load error.
window.addEventListener('vite:preloadError', () => {
  // Offline, a reload can't fetch the missing file either, and would throw away the page.
  if (!connection.online() || sessionStorage.getItem('t10:chunk-reload')) return
  sessionStorage.setItem('t10:chunk-reload', '1')
  window.location.reload()
})
window.addEventListener('load', () =>
  setTimeout(() => sessionStorage.removeItem('t10:chunk-reload'), 10_000),
)

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')

// These replace React's own logging, so they log too.
const onError = (error: unknown) => {
  console.error(error)
  reportError(error)
}

// Once per page load, outside React, which may call a component more than once.
const opening = takeOpening()

createRoot(root, { onCaughtError: onError, onUncaughtError: onError }).render(
  <StrictMode>
    <RouterProvider router={router} />
    <OpeningScreen play={opening} />
    {ANALYTICS ? <Analytics beforeSend={beforeSend} /> : null}
  </StrictMode>,
)
