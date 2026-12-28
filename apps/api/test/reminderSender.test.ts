import { beforeEach, describe, expect, it, vi } from 'vitest'

const { sendNotification } = vi.hoisted(() => ({ sendNotification: vi.fn() }))
vi.mock('web-push', () => ({ sendNotification, WebPushError: class extends Error {} }))

import { webPushSender } from '../src/modules/reminders'

describe('webPushSender', () => {
  beforeEach(() => sendNotification.mockReset().mockResolvedValue({ statusCode: 201 }))

  it('lets a newer reminder replace one still waiting, and gives up when told to', async () => {
    const send = webPushSender({ subject: 'https://x.test', publicKey: 'p', privateKey: 'k' })
    const sub = { endpoint: 'https://web.push.apple.com/a', keys: { p256dh: 'p', auth: 'a' } }
    expect(await send(sub, '{}', 7200)).toBe('sent')
    expect(sendNotification).toHaveBeenCalledWith(
      sub,
      '{}',
      expect.objectContaining({ topic: 'daily-reminder', TTL: 7200 }),
    )
  })
})
