// Spec 23 section 11: formatting shared by the banner (browser), the inbox
// item and the email (server). No server imports: safe in client components.

/** A maintenance window in one timezone, e.g.
 *  "Tuesday 5 January, 22:00 to 23:30 GMT" or, across midnight,
 *  "Tuesday 5 January, 23:00 to Wednesday 6 January, 01:00 GMT". */
export function formatWindow(startIso: string, endIso: string | null, timeZone?: string): string {
  const start = new Date(startIso)
  const tz = timeZone ? { timeZone } : {}
  const day = (d: Date) => new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', ...tz }).format(d)
  const time = (d: Date) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, ...tz }).format(d)
  const zone = (d: Date) =>
    new Intl.DateTimeFormat('en-GB', { timeZoneName: 'short', ...tz }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value ?? ''
  if (!endIso) return `${day(start)}, from ${time(start)} ${zone(start)}`.trim()
  const end = new Date(endIso)
  const sameDay = day(start) === day(end)
  return sameDay
    ? `${day(start)}, ${time(start)} to ${time(end)} ${zone(end)}`.trim()
    : `${day(start)}, ${time(start)} to ${day(end)}, ${time(end)} ${zone(end)}`.trim()
}

/** A call-to-action or body link is allowed if it is an app path ("/x", not
 *  "//x") or an https URL. Anything else (javascript:, data:, http:) is not. */
export function isSafeLink(url: string | null | undefined): boolean {
  if (!url) return false
  const u = url.trim()
  if (u.startsWith('/')) return !u.startsWith('//') && !u.startsWith('/\\')
  try {
    return new URL(u).protocol === 'https:'
  } catch {
    return false
  }
}

export type BodySegment = { text: string; href?: string }

/** "Plain text with links" (11.2): split the body into text and https links. */
export function linkify(body: string): BodySegment[] {
  const out: BodySegment[] = []
  const re = /https:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g
  let last = 0
  for (const m of body.matchAll(re)) {
    const i = m.index ?? 0
    if (i > last) out.push({ text: body.slice(last, i) })
    out.push({ text: m[0], href: m[0] })
    last = i + m[0].length
  }
  if (last < body.length) out.push({ text: body.slice(last) })
  return out
}
