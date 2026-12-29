import { sendEmail } from '@/lib/email/send'
import { CATEGORIES, isCategoryKey } from '../categories'
import type { Brand } from '../brand'
import { absoluteUrl } from '../brand'
import type { DeliveryRow } from '../dispatch'
import type { EmailRender } from '../templates/types'
import { renderEmailLayout } from '../templates/layout'
import { createUnsubscribeToken, unsubscribeApiUrl, unsubscribePageUrl } from '../unsubscribe'

// Spec 23 section 5.2: the email channel adapter. The only place, besides
// the dev test route, that calls sendEmail(). Adds the base layout, the
// plain text part, List-Unsubscribe headers and the idempotency key.

export async function sendNotificationEmail(args: {
  row: DeliveryRow
  to: string
  brand: Brand
  rendered: EmailRender
}) {
  const { row, to, brand, rendered } = args
  const categoryLabel = isCategoryKey(row.category) ? CATEGORIES[row.category].label : undefined

  // Non-mandatory email carries one-click unsubscribe (section 8.3). The
  // token's issue date comes from the delivery row, so a retry renders the
  // same body and the idempotency key still matches.
  let unsubscribeToken: string | null = null
  if (!row.mandatory) {
    unsubscribeToken = createUnsubscribeToken({
      userId: row.recipient_user_id,
      email: row.recipient_user_id ? null : to,
      category: row.category,
      issuedAt: row.created_at,
    })
  }

  let subject: string
  let html: string
  let text: string
  if (rendered.kind === 'raw') {
    ;({ subject, html, text } = rendered)
  } else {
    ;({ subject, html, text } = renderEmailLayout(rendered.content, brand, {
      reason: rendered.reason,
      unsubscribeUrl: unsubscribeToken ? unsubscribePageUrl(unsubscribeToken) : undefined,
      manageUrl: row.recipient_user_id ? absoluteUrl(brand.appUrl, '/account/notifications') : undefined,
      categoryLabel,
    }))
  }

  const headers: Record<string, string> = {}
  if (unsubscribeToken) {
    // HTTPS one-click only (RFC 8058). A mailto: target needs an inbound
    // mailbox that processes requests; add it once one exists.
    headers['List-Unsubscribe'] = `<${unsubscribeApiUrl(unsubscribeToken)}>`
    headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click'
  }

  return sendEmail({
    to,
    from: brand.from,
    subject,
    html,
    text,
    ...(brand.replyTo ? { replyTo: brand.replyTo } : {}),
    headers,
    idempotencyKey: `notification-delivery/${row.id}`,
  })
}
