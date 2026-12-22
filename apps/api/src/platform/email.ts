const BREVO_URL = 'https://api.brevo.com/v3/smtp/email'
const SEND_TIMEOUT_MS = 8_000

export interface EmailMessage {
  to: string
  subject: string
  text: string
  html: string
}

/** Resolves once the vendor has accepted the message. Throws otherwise, never quoting the address. */
export type SendEmail = (message: EmailMessage) => Promise<void>

/** Brevo's HTTP API (ADR-0022 §3): an EU sender, over plain fetch. The one place that knows the vendor. */
export function createBrevoSender({
  apiKey,
  from,
  fetch: fetchImpl = fetch,
}: {
  apiKey: string
  from: { name: string; email: string }
  fetch?: typeof fetch
}): SendEmail {
  return async ({ to, subject, text, html }) => {
    const res = await fetchImpl(BREVO_URL, {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        sender: from,
        to: [{ email: to }],
        subject,
        textContent: text,
        htmlContent: html,
      }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`email vendor answered ${res.status}`)
  }
}
