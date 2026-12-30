import type { ProblemReportRequest, ReportDevice, ReportPage } from '@t10/contracts'
import { isIos, isStandalone } from './install'

const SECTIONS = new Map<string, ReportPage>(
  Object.entries({
    daily: 'daily',
    'play-more': 'play_more',
    unlimited: 'play_more',
    stats: 'stats',
    achievements: 'stats',
    league: 'league',
    settings: 'settings',
  } as const),
)

/** The kind of page only: an address can hold a round id, which belongs to a player. */
export function reportPage(pathname: string): ReportPage {
  const [first = '', , third] = pathname.split('/').filter(Boolean)
  if (first === '') return 'home'
  if (first === 'play') return third === 'results' ? 'results' : 'round'
  return SECTIONS.get(first) ?? 'other'
}

export function reportDevice(): ReportDevice {
  if (isIos()) return 'iphone_ipad'
  const agent = navigator.userAgent
  if (/Android/.test(agent)) return 'android'
  if (/Windows/.test(agent)) return 'windows'
  return /Macintosh/.test(agent) ? 'mac' : 'other'
}

/** What goes with the player's words. The form lists it (`ReportProblem`), and so does the privacy page. */
export const reportContext = (
  page: ReportPage,
): Omit<ProblemReportRequest, 'title' | 'details'> => ({
  page,
  device: reportDevice(),
  installed: isStandalone(),
  version: /^[0-9a-f]{7,40}$/.test(RELEASE.commit) ? RELEASE.commit : null,
})
