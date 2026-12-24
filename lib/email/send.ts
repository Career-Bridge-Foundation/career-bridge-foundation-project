// Raw Resend transport. Since Spec 23 (Notifications Platform) the only
// callers are lib/notifications/channels/email.ts and the dev test route:
// features send through notify() in lib/notifications, never this directly.

type SendEmailParams = {
  to: string | string[];
  from: string;
  subject: string;
  html: string;
  /** Plain text part. Spec 23 requires one on every notification email. */
  text?: string;
  replyTo?: string;
  /** Extra MIME headers, e.g. List-Unsubscribe. */
  headers?: Record<string, string>;
  /** Resend Idempotency-Key (max 256 chars, honoured for 24 hours). A
   *  retried request with the same key returns the original response
   *  instead of sending a second email. */
  idempotencyKey?: string;
};

type SendResult =
  | { ok: true; id: string }
  | {
      ok: false;
      error: string;
      /** HTTP status from Resend; absent for network errors or a missing key. */
      status?: number;
      /** True for network errors, 429 and 5xx: worth trying again later. */
      retryable: boolean;
    };

export async function sendEmail(params: SendEmailParams): Promise<SendResult> {
  const apiKey = (process.env.RESEND_API_KEY ?? '').trim().replace(/^RESEND_API_KEY=/i, '').split(/\s/)[0];
  if (!apiKey) return { ok: false, error: 'RESEND_API_KEY is not set', retryable: false };

  const { to, from, subject, html, text, replyTo, headers, idempotencyKey } = params;

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey.slice(0, 256) } : {}),
      },
      body: JSON.stringify({
        from,
        to: Array.isArray(to) ? to : [to],
        subject,
        html,
        ...(text ? { text } : {}),
        ...(replyTo ? { reply_to: replyTo } : {}),
        ...(headers && Object.keys(headers).length ? { headers } : {}),
      }),
    });

    const body = await res.json().catch(() => null);

    if (!res.ok) {
      const message =
        body && typeof body.message === 'string' ? body.message : `Resend responded ${res.status}`;
      return { ok: false, error: message, status: res.status, retryable: res.status === 429 || res.status >= 500 };
    }
    if (!body?.id) return { ok: false, error: 'Resend returned no message id', status: res.status, retryable: true };

    return { ok: true, id: body.id };
  } catch (err) {
    console.error('[SEND] fetch threw', err);
    return { ok: false, error: err instanceof Error ? err.message : String(err), retryable: true };
  }
}
