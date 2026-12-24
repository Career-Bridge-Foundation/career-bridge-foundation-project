import type { Brand } from '../brand'
import type { EmailContent } from './layout'

export type Severity = 'info' | 'warning' | 'critical'

export type InAppContent = {
  title: string
  body?: string
  /** App-relative path, e.g. "/account/notifications". */
  actionUrl?: string
  severity?: Severity
}

/** Web push (Spec 23 section 12.4): what shows on a lock screen. Title and
 *  a generic body only: no scores, verdicts, candidate or third-party names.
 *  The detail loads after the tap, behind sign-in. */
export type PushContent = {
  title: string
  body?: string
  /** App-relative path opened on tap. Defaults to the inbox item's link. */
  url?: string
}

export type InAppCtx = {
  /** Collapsed count (1 for a fresh item). */
  count: number
  /** Name of whoever the event is from: partner brand name or "Evidentize". */
  brandName: string
}

export type EmailCtx = { brand: Brand }

export type EmailRender =
  /** Wrapped in the shared base layout (the normal case). */
  | { kind: 'layout'; content: EmailContent; reason: string }
  /** A complete email built elsewhere (the auth hook keeps its own design). */
  | { kind: 'raw'; subject: string; html: string; text: string }
