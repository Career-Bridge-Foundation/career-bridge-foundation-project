import { absoluteUrl } from '../brand'
import type { EmailCtx, EmailRender, InAppContent } from './types'

// Spec 23 section 7.6, Slice 4: security notices. Mandatory for every
// audience (category `security`), Evidentize sender (decision 10: platform
// security is an Evidentize matter). Every email says what happened, when,
// and what to do if it wasn't them. Nothing here asks for a password or
// links to a sign-in form: a notice that looks like a phishing email
// trains people to click phishing emails.

const REASON = 'This is a security notice about your account. It is sent for every change of this kind and cannot be switched off.'

/** Where someone who didn't make the change gets help. A mailto, because
 *  the person may no longer be able to sign in (section 7.6: the old
 *  address must have a "this was not me" route to support). */
export function supportContact(): { email: string; url: string } {
  const email = process.env.SECURITY_SUPPORT_EMAIL?.trim() || 'support@careerbridgefoundation.zohodesk.eu'
  return { email, url: `mailto:${email}?subject=${encodeURIComponent('Security: this was not me')}` }
}

const notMe = (what: string) => {
  const s = supportContact()
  return [
    { kind: 'p' as const, text: `If this wasn't you, contact support straight away at ${s.email} and we will help you secure your account.${what ? ` ${what}` : ''}` },
  ]
}

// ── security.password_changed ────────────────────────────────

export type PasswordChangedPayload = { at: string }

export function passwordChangedInApp(p: PasswordChangedPayload): InAppContent {
  return { title: 'Your password was changed', body: `Changed on ${p.at}. If this wasn't you, contact support.`, actionUrl: '/account/settings', severity: 'warning' }
}

export function passwordChangedEmail(p: PasswordChangedPayload, { brand }: EmailCtx): EmailRender {
  return {
    kind: 'layout',
    reason: REASON,
    content: {
      subject: 'Your password was changed',
      preheader: `Changed on ${p.at}.`,
      heading: 'Your password was changed',
      blocks: [
        { kind: 'p', text: `The password for your ${brand.name} account was changed on ${p.at}.` },
        { kind: 'p', text: 'If you made this change, you don’t need to do anything.' },
        ...notMe('You can also reset your password from the sign-in page.'),
      ],
      cta: { label: 'Contact support', url: supportContact().url },
    },
  }
}

// ── security.email_changed (to the old and the new address) ──

export type EmailChangedPayload = {
  oldEmail: string
  newEmail: string
  at: string
  /** 'old' = sent to the address that was replaced. */
  audience: 'old' | 'new'
  byAdmin: boolean
}

export function emailChangedInApp(p: EmailChangedPayload): InAppContent {
  return {
    title: 'Your account email was changed',
    body: `Now ${p.newEmail}${p.byAdmin ? ', changed by an administrator' : ''}. If this wasn't expected, contact support.`,
    actionUrl: '/account/settings',
    severity: 'warning',
  }
}

export function emailChangedEmail(p: EmailChangedPayload, { brand }: EmailCtx): EmailRender {
  const changed = p.byAdmin
    ? `An administrator changed the email address on your ${brand.name} account from ${p.oldEmail} to ${p.newEmail} on ${p.at}.`
    : `The email address on your ${brand.name} account was changed from ${p.oldEmail} to ${p.newEmail} on ${p.at}.`
  const blocks = p.audience === 'old'
    ? [
        { kind: 'p' as const, text: changed },
        { kind: 'p' as const, text: 'Emails about your account will now go to the new address, and this address can no longer be used to sign in.' },
        ...notMe('Write from this address, so we can tell it is you.'),
      ]
    : [
        { kind: 'p' as const, text: `${p.newEmail} is now the email address for your ${brand.name} account. It replaced ${p.oldEmail} on ${p.at}.` },
        { kind: 'p' as const, text: 'Use this address to sign in from now on.' },
        ...notMe(''),
      ]
  return {
    kind: 'layout',
    reason: REASON,
    content: {
      subject: 'Your account email was changed',
      preheader: p.audience === 'old' ? `It is now ${p.newEmail}.` : 'This is now your sign-in address.',
      heading: 'Your account email was changed',
      blocks,
      cta: { label: 'This wasn’t me', url: supportContact().url },
    },
  }
}

// ── security.new_sign_in ─────────────────────────────────────

export type NewSignInPayload = { device: string; country: string | null; at: string }

const where = (p: NewSignInPayload) => (p.country ? `${p.device}, ${p.country}` : p.device)

export function newSignInInApp(p: NewSignInPayload): InAppContent {
  return { title: 'New sign-in to your account', body: `${where(p)}, on ${p.at}. If this wasn't you, change your password.`, actionUrl: '/account/settings', severity: 'warning' }
}

export function newSignInEmail(p: NewSignInPayload, { brand }: EmailCtx): EmailRender {
  return {
    kind: 'layout',
    reason: REASON,
    content: {
      subject: `New sign-in to your ${brand.name} account`,
      preheader: `${where(p)}, on ${p.at}.`,
      heading: 'New sign-in to your account',
      blocks: [
        { kind: 'p', text: `Your account was signed in to from a device we haven't seen recently.` },
        { kind: 'details', rows: [
          { label: 'Device', value: p.device },
          ...(p.country ? [{ label: 'Approximate location', value: p.country }] : []),
          { label: 'When', value: p.at },
        ] },
        { kind: 'p', text: 'If this was you, you don’t need to do anything.' },
        ...notMe('Change your password from your account settings as well.'),
      ],
      cta: { label: 'Contact support', url: supportContact().url },
    },
  }
}

// ── security.role_changed ────────────────────────────────────

export type RoleChangedPayload = { fromLabel: string; toLabel: string; at: string }

export function roleChangedInApp(p: RoleChangedPayload): InAppContent {
  return { title: `Your access changed to ${p.toLabel}`, body: `Previously ${p.fromLabel}. Changed on ${p.at}.`, severity: 'warning' }
}

export function roleChangedEmail(p: RoleChangedPayload, { brand }: EmailCtx): EmailRender {
  return {
    kind: 'layout',
    reason: REASON,
    content: {
      subject: `Your ${brand.name} access has changed`,
      preheader: `You are now ${p.toLabel}.`,
      heading: 'Your access has changed',
      blocks: [
        { kind: 'p', text: `Your account changed from ${p.fromLabel} to ${p.toLabel} on ${p.at}. What you can see and do changes the next time you open the app.` },
        ...notMe('If you expected this change, you don’t need to do anything.'),
      ],
      cta: { label: 'Open the app', url: absoluteUrl(brand.appUrl, '/') },
    },
  }
}

// ── security.account_deleted ─────────────────────────────────

export type AccountDeletedPayload = { at: string }

export function accountDeletedEmail(p: AccountDeletedPayload, { brand }: EmailCtx): EmailRender {
  return {
    kind: 'layout',
    reason: 'This is the last email about your account, sent because it was deleted.',
    content: {
      subject: `Your ${brand.name} account has been deleted`,
      preheader: `Deleted on ${p.at}.`,
      heading: 'Your account has been deleted',
      blocks: [
        { kind: 'p', text: `Your ${brand.name} account was deleted on ${p.at}. You can no longer sign in, and we won't send you any more emails about it.` },
        ...notMe('We may still be able to help if you contact us soon.'),
      ],
    },
  }
}

// ── security.oauth_linked ────────────────────────────────────

export type OauthLinkedPayload = { provider: string; at: string }

export function oauthLinkedInApp(p: OauthLinkedPayload): InAppContent {
  return { title: `${p.provider} sign-in added to your account`, body: `Added on ${p.at}. If this wasn't you, contact support.`, actionUrl: '/account/settings', severity: 'warning' }
}

export function oauthLinkedEmail(p: OauthLinkedPayload, { brand }: EmailCtx): EmailRender {
  return {
    kind: 'layout',
    reason: REASON,
    content: {
      subject: `${p.provider} sign-in was added to your account`,
      preheader: `You can now sign in with ${p.provider}.`,
      heading: `${p.provider} sign-in was added`,
      blocks: [
        { kind: 'p', text: `Your ${brand.name} account can now be signed in to with ${p.provider}. This was set up on ${p.at}.` },
        ...notMe('If you set this up, you don’t need to do anything.'),
      ],
      cta: { label: 'Contact support', url: supportContact().url },
    },
  }
}

// ── security.account_changed (other Supabase security notices) ──

export type AccountChangedPayload = {
  change: 'identity_unlinked' | 'phone_changed' | 'mfa_enrolled' | 'mfa_unenrolled'
  detail?: string | null
  at: string
}

const CHANGE_TEXT: Record<AccountChangedPayload['change'], (d?: string | null) => string> = {
  identity_unlinked: (d) => `${d ? `${d} sign-in` : 'A sign-in method'} was removed from your account`,
  phone_changed: () => 'The phone number on your account was changed',
  mfa_enrolled: () => 'Two-step verification was added to your account',
  mfa_unenrolled: () => 'Two-step verification was removed from your account',
}

export function accountChangedInApp(p: AccountChangedPayload): InAppContent {
  return { title: CHANGE_TEXT[p.change](p.detail), body: `Changed on ${p.at}. If this wasn't you, contact support.`, actionUrl: '/account/settings', severity: 'warning' }
}

export function accountChangedEmail(p: AccountChangedPayload, { brand }: EmailCtx): EmailRender {
  const line = CHANGE_TEXT[p.change](p.detail)
  return {
    kind: 'layout',
    reason: REASON,
    content: {
      subject: line,
      preheader: `Changed on ${p.at}.`,
      heading: line,
      blocks: [
        { kind: 'p', text: `${line} on ${p.at}. This is your ${brand.name} account.` },
        ...notMe('If you made this change, you don’t need to do anything.'),
      ],
      cta: { label: 'Contact support', url: supportContact().url },
    },
  }
}
