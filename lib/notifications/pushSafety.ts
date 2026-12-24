import type { PushContent } from './templates/types'

// Spec 23 section 12.4 / AC26: nothing from the event's own data reaches a
// lock screen. The push templates are fixed strings, but this checks the
// rendered text against every value in the payload as a second line of
// defence: if any payload text (a name, title, verdict or score) shows up,
// the whole message is replaced with a generic one.

const GENERIC: PushContent = { title: 'You have a new notification', body: 'Open to see it.' }
const VERDICTS = /\b(distinction|merit|pass|fail(ed)?)\b/i
const NUMBERS = /\d/

function payloadStrings(v: unknown, out: string[] = [], depth = 0): string[] {
  if (depth > 4 || v == null) return out
  if (typeof v === 'string') {
    const t = v.trim()
    if (t.length >= 3) out.push(t.toLowerCase())
  } else if (typeof v === 'number') {
    out.push(String(v))
  } else if (Array.isArray(v)) {
    for (const x of v) payloadStrings(x, out, depth + 1)
  } else if (typeof v === 'object') {
    for (const x of Object.values(v as Record<string, unknown>)) payloadStrings(x, out, depth + 1)
  }
  return out
}

/** The content as it may be shown, plus why it was replaced if it was. */
export function lockScreenSafe(content: PushContent, payload: unknown): { content: PushContent; replaced: string | null } {
  const text = `${content.title} ${content.body ?? ''}`
  const lower = text.toLowerCase()
  if (NUMBERS.test(text)) return { content: { ...GENERIC, url: content.url }, replaced: 'contains a number' }
  if (VERDICTS.test(text)) return { content: { ...GENERIC, url: content.url }, replaced: 'contains a verdict word' }
  // Skip common short words in the payload (e.g. 'info') that also occur in generic copy.
  const hit = payloadStrings(payload).find((s) => s.length >= 4 && !/^(info|warning|critical|general|true|false|null)$/.test(s) && lower.includes(s))
  if (hit) return { content: { ...GENERIC, url: content.url }, replaced: 'contains payload text' }
  return { content, replaced: null }
}

/** Only app paths open on tap; anything else falls back to the inbox. */
export function safePushUrl(url: string | null | undefined, fallback: string): string {
  if (url && url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/\\')) return url
  return fallback
}
