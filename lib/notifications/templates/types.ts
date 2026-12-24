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
