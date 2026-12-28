import { sendNotification, WebPushError } from 'web-push'
import type { PushSend } from './service'

export interface Vapid {
  subject: string
  publicKey: string
  privateKey: string
}

/** Sends through the browser's push service with our VAPID keys (ADR-0028). */
export function webPushSender(vapid: Vapid): PushSend {
  return async (subscription, payload, ttlSeconds) => {
    try {
      await sendNotification(subscription, payload, {
        vapidDetails: vapid,
        TTL: ttlSeconds,
        // One still waiting for an offline device is replaced, not joined.
        topic: 'daily-reminder',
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
