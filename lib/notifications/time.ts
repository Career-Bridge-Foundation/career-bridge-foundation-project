import { supabaseServer } from '@/lib/supabase/server'

// Spec 23 Slice 3: recipient-local time for quiet hours (21:00 to 08:00,
// glossary) and 08:00 digests. Pure Intl, no date library: DST-safe because
// every conversion re-reads the zone's offset at the instant in question.

export const DEFAULT_TIMEZONE = 'Europe/London'
export const QUIET_START_HOUR = 21
export const QUIET_END_HOUR = 8
export const DIGEST_HOUR = 8

export function safeTimeZone(tz: string | null | undefined): string {
  if (!tz) return DEFAULT_TIMEZONE
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz })
    return tz
  } catch {
    return DEFAULT_TIMEZONE
  }
}

type Parts = { year: number; month: number; day: number; hour: number; minute: number; weekday: number }

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }

/** Wall-clock parts of `date` in `tz`. weekday: 0 = Sunday. */
export function localParts(date: Date, tz: string): Parts {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', hourCycle: 'h23', weekday: 'short',
  })
  const p: Record<string, string> = {}
  for (const part of f.formatToParts(date)) p[part.type] = part.value
  return {
    year: Number(p.year), month: Number(p.month), day: Number(p.day),
    hour: Number(p.hour) % 24, minute: Number(p.minute), weekday: WEEKDAYS[p.weekday] ?? 0,
  }
}

/** Offset of `tz` from UTC at `date`, in milliseconds. */
function offsetMs(date: Date, tz: string): number {
  const p = localParts(date, tz)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute)
  return asUtc - Math.floor(date.getTime() / 60_000) * 60_000
}

/** The instant that is `y-m-d h:00` wall-clock time in `tz`. */
export function zonedTime(y: number, m: number, d: number, h: number, tz: string): Date {
  const guess = Date.UTC(y, m - 1, d, h)
  let t = guess - offsetMs(new Date(guess), tz)
  t = guess - offsetMs(new Date(t), tz) // second pass settles DST edges
  return new Date(t)
}

export function inQuietHours(date: Date, tz: string): boolean {
  const { hour } = localParts(date, tz)
  return hour >= QUIET_START_HOUR || hour < QUIET_END_HOUR
}

/** Next `hour`:00 local strictly after `from` (today if still ahead, else tomorrow). */
export function nextLocalHour(from: Date, tz: string, hour: number): Date {
  const p = localParts(from, tz)
  const today = zonedTime(p.year, p.month, p.day, hour, tz)
  if (today.getTime() > from.getTime()) return today
  const tomorrow = new Date(Date.UTC(p.year, p.month - 1, p.day + 1))
  return zonedTime(tomorrow.getUTCFullYear(), tomorrow.getUTCMonth() + 1, tomorrow.getUTCDate(), hour, tz)
}

/** When a held non-urgent email may go: the end of quiet hours. */
export const quietHoursEnd = (from: Date, tz: string) => nextLocalHour(from, tz, QUIET_END_HOUR)

/** Next daily digest: 08:00 local. */
export const nextDailyDigest = (from: Date, tz: string) => nextLocalHour(from, tz, DIGEST_HOUR)

/** Next weekly digest: Monday 08:00 local. */
export function nextWeeklyDigest(from: Date, tz: string): Date {
  let t = nextLocalHour(from, tz, DIGEST_HOUR)
  for (let i = 0; i < 7 && localParts(t, tz).weekday !== 1; i++) {
    t = nextLocalHour(new Date(t.getTime() + 60_000), tz, DIGEST_HOUR)
  }
  return t
}

/** Timezones for users (profiles.timezone), defaulting to Europe/London. */
export async function userTimezones(userIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const ids = [...new Set(userIds)]
  if (!ids.length) return out
  const { data } = await supabaseServer.from('profiles').select('id, timezone').in('id', ids)
  for (const r of data ?? []) out.set(r.id as string, safeTimeZone(r.timezone as string | null))
  for (const id of ids) if (!out.has(id)) out.set(id, DEFAULT_TIMEZONE)
  return out
}
