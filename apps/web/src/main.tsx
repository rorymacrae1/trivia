import './app/zodConfig'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import { Analytics } from '@vercel/analytics/react'
import { beforeSend } from './app/analytics'
import { router } from './app/router'
import './styles/tokens.css'
import './styles/global.css'

// A deploy replaces the hashed chunks, so a tab opened before it can fail to load one. Reload once to pick up
// the new index.html; the sessionStorage flag stops a reload loop if the chunk is really missing, and then the
// route's error page (RouteError) shows. The event is not cancelled, so the route sees the real load error.
window.addEventListener('vite:preloadError', () => {
  if (sessionStorage.getItem('t10:chunk-reload')) return
  sessionStorage.setItem('t10:chunk-reload', '1')
  window.location.reload()
})
window.addEventListener('load', () =>
  setTimeout(() => sessionStorage.removeItem('t10:chunk-reload'), 10_000),
)

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')

createRoot(root).render(
  <StrictMode>
    <RouterProvider router={router} />
    {ANALYTICS ? <Analytics beforeSend={beforeSend} /> : null}
  </StrictMode>,
)
