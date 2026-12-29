import { absoluteUrl } from '../brand'
import type { EmailCtx, EmailRender } from './types'

// Spec 23 Slice 3: daily and weekly digests (AC22). One email listing the
// items the person chose to get as a summary, or that went over the daily
// cap, and hasn't already read in the app.

export type DigestItem = {
  /** Category label, e.g. "Review work". */
  label: string
  title: string
  body?: string | null
  /** App path or absolute URL. */
  url?: string | null
}

export type DigestPayload = {
  period: 'daily' | 'weekly'
  items: DigestItem[]
  /** Items beyond those listed (the list is capped). */
  moreCount: number
  /** App path of the inbox for this person's console. */
  inboxPath: string
}

const MAX_LISTED = 15

export function digestEmail(p: DigestPayload, { brand }: EmailCtx): EmailRender {
  const total = p.items.length + p.moreCount
  const noun = `update${total === 1 ? '' : 's'}`
  const when = p.period === 'daily' ? 'the past day' : 'the past week'
  const inbox = absoluteUrl(brand.appUrl, p.inboxPath)
  const listed = p.items.slice(0, MAX_LISTED)
  const more = p.moreCount + Math.max(0, p.items.length - MAX_LISTED)
  return {
    kind: 'layout',
    reason: `You received this because you chose ${p.period} summaries in your ${brand.name} notification settings.`,
    content: {
      subject: `Your ${p.period} summary: ${total} ${noun}`,
      preheader: `${total} ${noun} you haven't seen yet.`,
      heading: `Your ${p.period} summary`,
      blocks: [
        { kind: 'p', text: `Here ${total === 1 ? 'is' : 'are'} ${total} ${noun} from ${when} that you haven't opened yet.` },
        {
          kind: 'items',
          items: listed.map((it) => ({
            label: it.label,
            title: it.title,
            body: it.body ?? undefined,
            url: it.url ? absoluteUrl(brand.appUrl, it.url) : undefined,
          })),
        },
        ...(more > 0 ? [{ kind: 'note' as const, text: `And ${more} more in your inbox.` }] : []),
      ],
      cta: { label: 'Open your notifications', url: inbox },
    },
  }
}
