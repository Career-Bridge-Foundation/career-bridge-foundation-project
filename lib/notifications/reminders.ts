import { supabaseServer } from '@/lib/supabase/server'
import { notify } from './notify'
import { simulationPath, simulationTitle } from './context'
import { localParts, userTimezones } from './time'

// Spec 23 Slice 3: the reminder sweep (AC19), hourly from pg_cron via
// /api/internal/notifications/reminders.
//
//   reminders.credits_unused       newest credit grant 3 days old, then 10,
//                                  balance still above 0, no activation since.
//   reminders.simulation_stalled   session in_progress, last activity 2 days
//                                  ago, then 7.
//
// Not built on purpose: reminders.code_expiring. The spec wants it only if a
// sponsor code's expiry applies to credits already held. It doesn't: the
// published terms say "Credits do not expire once they are in your account"
// (migration 20260824_001), and activation never checks a code's expiry.
//
// AC19, at most twice per subject: each send's dedupe key is
// <event>:<subject>:<step>, so step 1 and step 2 can each happen once. The
// subject of a credits reminder is the grant (a new grant restarts the
// clock); of a stall reminder, the session.
// AC19, stop as soon as the candidate acts: the conditions are re-checked
// on every run, and nothing is queued ahead.
//
// Cadence preset (partner_notification_settings.reminder_preset, 8.2):
//   standard  both steps
//   light     the later step only (one reminder at 10 or 7 days)
//   off       none
// Candidates without a partner get standard. A partner switching the
// reminders category off (AC14) is enforced in notify().
//
// Only sends during the candidate's daytime (09:00 to 20:00 local), so a
// reminder never waits out quiet hours and arrives after they've acted.
// Work older than LOOKBACK_DAYS is ignored, so switching this on doesn't
// remind everyone about months-old credits.

const LOOKBACK_DAYS = 30
const DAY = 86_400_000
const CHUNK = 200

const CREDITS_STEPS = { 1: 3, 2: 10 } as const
const STALL_STEPS = { 1: 2, 2: 7 } as const

type Preset = 'standard' | 'light' | 'off'
type Step = 1 | 2

export type ReminderRunResult = {
  creditsUnused: { candidates: number; sent: number }
  simulationStalled: { sessions: number; sent: number }
  skippedNight: number
  errors: number
}

function chunks<T>(list: T[]): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += CHUNK) out.push(list.slice(i, i + CHUNK))
  return out
}

/** Which step is due for something `ageDays` old, given the preset. */
export function dueStep(ageDays: number, steps: { 1: number; 2: number }, preset: Preset): Step | null {
  if (preset === 'off') return null
  if (ageDays >= steps[2]) return 2
  if (ageDays >= steps[1] && preset === 'standard') return 1
  return null
}

const daytime = (now: Date, tz: string) => {
  const h = localParts(now, tz).hour
  return h >= 9 && h < 20
}

async function presets(partnerIds: string[]): Promise<Map<string, Preset>> {
  const out = new Map<string, Preset>()
  const ids = [...new Set(partnerIds)]
  if (!ids.length) return out
  const { data } = await supabaseServer
    .from('partner_notification_settings')
    .select('partner_id, reminder_preset')
    .in('partner_id', ids)
  for (const r of data ?? []) out.set(r.partner_id as string, (r.reminder_preset as Preset) ?? 'standard')
  return out
}

/** Dedupe keys that already exist, so the sweep skips them without a write. */
async function existingKeys(keys: string[]): Promise<Set<string>> {
  const out = new Set<string>()
  for (const part of chunks(keys)) {
    const { data } = await supabaseServer.from('notification_events').select('dedupe_key').in('dedupe_key', part)
    for (const r of data ?? []) out.add(r.dedupe_key as string)
  }
  return out
}

type Candidate = { userId: string; partnerId: string | null; portfolioId: string }

export async function runReminders(now = new Date()): Promise<ReminderRunResult> {
  const result: ReminderRunResult = {
    creditsUnused: { candidates: 0, sent: 0 },
    simulationStalled: { sessions: 0, sent: 0 },
    skippedNight: 0,
    errors: 0,
  }
  const since = new Date(now.getTime() - LOOKBACK_DAYS * DAY).toISOString()

  // ── Gather work ─────────────────────────────────────────
  type Job = { key: string; userId: string; partnerId: string | null; send: () => Promise<boolean>; kind: 'credits' | 'stall' }
  const jobs: Job[] = []

  // credits_unused: newest positive grant per candidate inside the lookback.
  const { data: grants, error: gErr } = await supabaseServer
    .from('credit_ledger')
    .select('id, candidate_id, created_at')
    .gt('delta', 0)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(5000)
  if (gErr) throw new Error(`grants: ${gErr.message}`)
  const newest = new Map<string, { id: string; at: string }>()
  for (const g of grants ?? []) {
    if (!newest.has(g.candidate_id as string)) newest.set(g.candidate_id as string, { id: g.id as string, at: g.created_at as string })
  }
  // Old enough for step 1.
  const creditCands = [...newest.entries()].filter(([, g]) => now.getTime() - Date.parse(g.at) >= CREDITS_STEPS[1] * DAY)
  result.creditsUnused.candidates = creditCands.length

  const portfolioIds = creditCands.map(([id]) => id)
  const portfolios = new Map<string, Candidate>()
  const balances = new Map<string, number>()
  const activatedSince = new Map<string, string>() // latest activation
  for (const part of chunks(portfolioIds)) {
    const [pf, ledger, acts] = await Promise.all([
      supabaseServer.from('portfolio_profiles').select('id, user_id, provisioned_by_partner').in('id', part),
      supabaseServer.from('credit_ledger').select('candidate_id, delta').in('candidate_id', part),
      supabaseServer.from('simulation_activations').select('candidate_id, activated_at').in('candidate_id', part).gte('activated_at', since),
    ])
    for (const r of pf.data ?? []) {
      portfolios.set(r.id as string, {
        portfolioId: r.id as string,
        userId: r.user_id as string,
        partnerId: (r.provisioned_by_partner as string | null) ?? null,
      })
    }
    for (const r of ledger.data ?? []) {
      balances.set(r.candidate_id as string, (balances.get(r.candidate_id as string) ?? 0) + (r.delta as number))
    }
    for (const r of acts.data ?? []) {
      const prev = activatedSince.get(r.candidate_id as string)
      if (!prev || (r.activated_at as string) > prev) activatedSince.set(r.candidate_id as string, r.activated_at as string)
    }
  }

  // simulation_stalled: open sessions started inside the lookback, 2+ days ago.
  const { data: sessions, error: sErr } = await supabaseServer
    .from('simulation_sessions')
    .select('id, user_id, simulation_slug, started_at, updated_at')
    .eq('status', 'in_progress')
    .gte('started_at', since)
    .lte('started_at', new Date(now.getTime() - STALL_STEPS[1] * DAY).toISOString())
    .limit(5000)
  if (sErr) throw new Error(`sessions: ${sErr.message}`)
  result.simulationStalled.sessions = sessions?.length ?? 0

  // Last activity = latest of start, row update, saved response, attachment.
  const lastActive = new Map<string, number>()
  for (const s of sessions ?? []) {
    lastActive.set(s.id as string, Math.max(Date.parse(s.started_at as string), s.updated_at ? Date.parse(s.updated_at as string) : 0))
  }
  const sessionIds = [...lastActive.keys()]
  const sessionUsers = [...new Set((sessions ?? []).map((s) => s.user_id as string))]
  const partnerOfUser = new Map<string, string | null>()
  for (const part of chunks(sessionIds)) {
    const [resp, att] = await Promise.all([
      supabaseServer.from('simulation_responses').select('session_id, saved_at').in('session_id', part),
      supabaseServer.from('simulation_session_attachments').select('session_id, created_at').in('session_id', part),
    ])
    for (const r of resp.data ?? []) {
      const t = r.saved_at ? Date.parse(r.saved_at as string) : 0
      if (t > (lastActive.get(r.session_id as string) ?? 0)) lastActive.set(r.session_id as string, t)
    }
    for (const r of att.data ?? []) {
      const t = r.created_at ? Date.parse(r.created_at as string) : 0
      if (t > (lastActive.get(r.session_id as string) ?? 0)) lastActive.set(r.session_id as string, t)
    }
  }
  for (const part of chunks(sessionUsers)) {
    const { data } = await supabaseServer.from('portfolio_profiles').select('user_id, provisioned_by_partner').in('user_id', part)
    for (const r of data ?? []) partnerOfUser.set(r.user_id as string, (r.provisioned_by_partner as string | null) ?? null)
  }

  // ── Presets and timezones ───────────────────────────────
  const allPartners = [
    ...[...portfolios.values()].map((c) => c.partnerId),
    ...[...partnerOfUser.values()],
  ].filter((p): p is string => !!p)
  const allUsers = [...[...portfolios.values()].map((c) => c.userId), ...sessionUsers]
  const [presetOf, zones] = await Promise.all([presets(allPartners), userTimezones(allUsers)])
  const presetFor = (partnerId: string | null): Preset => (partnerId ? presetOf.get(partnerId) ?? 'standard' : 'standard')

  // ── Build jobs ──────────────────────────────────────────
  for (const [portfolioId, grant] of creditCands) {
    const c = portfolios.get(portfolioId)
    if (!c) continue
    const credits = balances.get(portfolioId) ?? 0
    if (credits <= 0) continue // spent, or nothing left
    const lastAct = activatedSince.get(portfolioId)
    if (lastAct && lastAct > grant.at) continue // acted since the grant
    const step = dueStep((now.getTime() - Date.parse(grant.at)) / DAY, CREDITS_STEPS, presetFor(c.partnerId))
    if (!step) continue
    const key = `reminders.credits_unused:${grant.id}:${step}`
    jobs.push({
      key, kind: 'credits', userId: c.userId, partnerId: c.partnerId,
      send: async () => {
        const r = await notify({
          eventKey: 'reminders.credits_unused',
          recipients: [{ userId: c.userId }],
          partnerId: c.partnerId,
          subject: { type: 'credit_grant', id: grant.id },
          payload: { credits, step },
          dedupeKey: key,
          dispatch: 'none', // the minute sweep sends the email
        })
        return !!r.eventId && !r.deduped
      },
    })
  }

  const titles = new Map<string, Promise<string>>()
  for (const s of sessions ?? []) {
    const userId = s.user_id as string
    const partnerId = partnerOfUser.get(userId) ?? null
    const idle = (now.getTime() - (lastActive.get(s.id as string) ?? now.getTime())) / DAY
    const step = dueStep(idle, STALL_STEPS, presetFor(partnerId))
    if (!step) continue
    const slug = s.simulation_slug as string
    const key = `reminders.simulation_stalled:${s.id}:${step}`
    jobs.push({
      key, kind: 'stall', userId, partnerId,
      send: async () => {
        if (!titles.has(slug)) titles.set(slug, simulationTitle(slug))
        const r = await notify({
          eventKey: 'reminders.simulation_stalled',
          recipients: [{ userId }],
          partnerId,
          subject: { type: 'simulation_session', id: s.id as string },
          payload: { simulationTitle: await titles.get(slug)!, simulationPath: simulationPath(slug), step },
          dedupeKey: key,
          dispatch: 'none', // the minute sweep sends the email
        })
        return !!r.eventId && !r.deduped
      },
    })
  }

  // ── Send ────────────────────────────────────────────────
  const done = await existingKeys(jobs.map((j) => j.key))
  for (const job of jobs) {
    if (done.has(job.key)) continue
    if (!daytime(now, zones.get(job.userId) ?? 'Europe/London')) {
      result.skippedNight++
      continue
    }
    try {
      if (await job.send()) {
        if (job.kind === 'credits') result.creditsUnused.sent++
        else result.simulationStalled.sent++
      }
    } catch (err) {
      result.errors++
      console.error('[reminders] send failed', job.key, err)
    }
  }
  return result
}
