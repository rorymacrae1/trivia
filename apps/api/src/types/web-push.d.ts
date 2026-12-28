// web-push 4 ships no types: the part we use (ADR-0028).
declare module 'web-push' {
  export interface PushSubscription {
    endpoint: string
    keys: { p256dh: string; auth: string }
  }
  export interface SendOptions {
    vapidDetails: { subject: string; publicKey: string; privateKey: string }
    TTL?: number
    topic?: string
    urgency?: 'very-low' | 'low' | 'normal' | 'high'
    timeout?: number
  }
  export class WebPushError extends Error {
    statusCode: number
  }
  export function sendNotification(
    subscription: PushSubscription,
    payload: string,
    options: SendOptions,
  ): Promise<{ statusCode: number }>
  export function generateVAPIDKeys(): { publicKey: string; privateKey: string }
}
