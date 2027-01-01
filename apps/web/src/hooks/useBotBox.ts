import { useSyncExternalStore } from 'react'
import { botBox } from '../lib/botBox'

/** True while Cloudflare shows the player a box to tick, over the bottom of the page. */
export const useBotBox = (): boolean => useSyncExternalStore(botBox.subscribe, botBox.shown)
