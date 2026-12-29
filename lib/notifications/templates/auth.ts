import { authEmailSubject, renderAuthHookEmail } from '@/lib/email/templates/auth-hook'
import type { EmailCtx, EmailRender } from './types'
import { htmlToText } from './layout'

// auth.* (Supabase Send Email hook). The hook keeps its own design
// (lib/email/templates/auth-hook.ts). Only actionType is stored in the
// delivery row: the confirmation link and code are single-use secrets, so
// they are passed in memory for the one inline send and never persisted
// (Spec 23 decision 11). These deliveries are not retryable from the sweep.

export const AUTH_ACTION_TYPES = ['signup', 'recovery', 'magiclink', 'email_change', 'invite', 'reauthentication'] as const
export type AuthActionType = (typeof AUTH_ACTION_TYPES)[number]

export type AuthEmailPayload = { actionType: string }
export type AuthEmailTransient = { confirmationUrl: string | null; otpCode: string | null }

export function authEventKey(actionType: string): `auth.${AuthActionType}` | 'auth.other' {
  return (AUTH_ACTION_TYPES as readonly string[]).includes(actionType)
    ? (`auth.${actionType}` as `auth.${AuthActionType}`)
    : 'auth.other'
}

export function authEmail(
  p: AuthEmailPayload,
  { brand }: EmailCtx,
  transient: Partial<AuthEmailTransient> | undefined,
): EmailRender {
  if (!transient || (!transient.confirmationUrl && !transient.otpCode)) {
    // Picked up by the sweep without its in-memory secrets: cannot render.
    throw new NonRetryableRenderError('auth email has no confirmation link or code (single-use secrets are never stored)')
  }
  const html = renderAuthHookEmail({
    actionType: p.actionType,
    confirmationUrl: transient.confirmationUrl ?? null,
    otpCode: transient.otpCode ?? null,
    senderName: brand.name,
    logoUrl: brand.logoUrl,
    accentColor: brand.accentColor,
  })
  return { kind: 'raw', subject: authEmailSubject(p.actionType, brand.name), html, text: htmlToText(html) }
}

export class NonRetryableRenderError extends Error {}
