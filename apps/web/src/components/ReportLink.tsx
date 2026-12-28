import { Link, useLocation } from 'react-router'
import { DATA_SOURCE } from '../data/source'
import { reportPage } from '../lib/problemReport'

/** To the form, noting which kind of page the player is on (ADR-0038). A build with no server has nobody to tell. */
export function ReportLink() {
  const { pathname, state } = useLocation()
  if (DATA_SOURCE !== 'api') return null
  // Tapped again on the form itself: keep the page they first came from.
  const next = pathname === '/report' ? state : { page: reportPage(pathname) }
  return (
    <Link to="/report" state={next}>
      Report a problem
    </Link>
  )
}
