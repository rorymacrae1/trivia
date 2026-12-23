import { sendNotification, WebPushError } from 'web-push'
import type { PushSend } from './service'

export interface Vapid {
  subject: string
  publicKey: string
  privateKey: string
}

/** Sends through the browser's push service with our VAPID keys (ADR-0028). The reminder lasts 12 hours unsent. */
export function webPushSender(vapid: Vapid): PushSend {
  return async (subscription, payload) => {
    try {
      await sendNotification(subscription, payload, {
        vapidDetails: vapid,
        TTL: 12 * 3600,
        urgency: 'normal',
        timeout: 10_000,
      })
      return 'sent'
    } catch (err) {
      if (err instanceof WebPushError && (err.statusCode === 404 || err.statusCode === 410))
        return 'gone'
      return 'failed'
    }
  }
}
