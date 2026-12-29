import { FIXTURES } from './fixtures'
import { getEventDef, type EventKey } from './registry'
import { renderEmailLayout } from './templates/layout'
import type { Brand } from './brand'

const AUTH_TRANSIENT = { confirmationUrl: 'https://app.evidentize.io/auth/callback?token_hash=example&type=signup', otpCode: '123456' }

/** An event's email with made-up data, through the same layout notify()
 *  uses. Null if the event has no email or no preview data. */
export function renderPreview(eventKey: string, brand: Brand): { subject: string; html: string; text: string } | null {
  const def = getEventDef(eventKey)
  if (!def?.email) return null
  const isAuth = eventKey.startsWith('auth.')
  const payload = isAuth ? { actionType: eventKey.replace(/^auth\./, '') } : FIXTURES[eventKey as EventKey]
  if (!payload) return null
  const rendered = def.email(payload, { brand }, isAuth ? AUTH_TRANSIENT : undefined)
  return rendered.kind === 'raw'
    ? rendered
    : renderEmailLayout(rendered.content, brand, {
        reason: rendered.reason,
        unsubscribeUrl: `${brand.neutralAppUrl}/unsubscribe?token=preview`,
        manageUrl: `${brand.appUrl}/account/notifications`,
      })
}

export const hasPreview = (eventKey: string): boolean =>
  !!getEventDef(eventKey)?.email && (eventKey.startsWith('auth.') || !!FIXTURES[eventKey as EventKey])
