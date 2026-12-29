import { createClient, supabaseServer } from '@/lib/supabase/server'
import { disciplineLabel } from './context'
import type { ActiveAnnouncement } from './announcements'

// Spec 23 section 11.6: system banners, worked out from the data rather
// than authored. Served with announcements by /api/announcements/active.
//
// partner access ended: a partner (or an admin narrowing a partner's
// range) revoked a candidate's discipline in the last 14 days, and it hasn't
// been granted again since. One banner per programme listing the
// disciplines. The inbox item and email for the same event are
// access.discipline_removed (Slice 2); this banner says the same thing.
// Dismissal is per revoked entitlement, so a later removal shows again.
//
// terms acceptance required: middleware sends a candidate with outstanding
// terms to /accept-terms on their next page load. This banner reaches the
// ones who already had a page open when new terms were published. It can't
// be dismissed: it goes when they accept.
//
// The other two system banners live in the browser: email bouncing
// (EmailBouncingBanner) and push permission revoked (PushPrompt).

const WINDOW_DAYS = 14
const KEY = 'partner_access_ended'

export type SystemBanner = ActiveAnnouncement & { system: true; keys: string[] }

const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)

export const TERMS_BANNER_ID = 'sys:terms_required'

/** Same check as the middleware gate, as the signed-in candidate. */
export async function termsRequired(ctx: { role: string }): Promise<SystemBanner | null> {
  if (ctx.role !== 'candidate') return null
  const supabase = await createClient()
  const { data: outstanding, error } = await supabase.rpc('candidate_has_outstanding_terms')
  if (error) throw new Error(error.message)
  if (!outstanding) return null
  return {
    id: TERMS_BANNER_ID,
    system: true,
    keys: [],
    title: 'Please accept the latest terms to carry on',
    body: 'The terms have been updated. Your work, results and credentials are safe, and you can carry on as soon as you accept.',
    severity: 'warning',
    kind: 'legal',
    ctaLabel: 'Review the terms',
    ctaUrl: '/accept-terms',
    windowStartsAt: null,
    windowEndsAt: null,
    endsAt: null,
    dismissible: false,
  }
}

export async function partnerAccessEnded(ctx: { userId: string; role: string }, now = new Date()): Promise<SystemBanner[]> {
  if (ctx.role !== 'candidate') return []
  const { data: portfolio } = await supabaseServer.from('portfolio_profiles').select('id').eq('user_id', ctx.userId).maybeSingle()
  const portfolioId = portfolio?.id as string | undefined
  if (!portfolioId) return []

  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000).toISOString()
  const [{ data: revoked }, { data: active }] = await Promise.all([
    supabaseServer
      .from('candidate_entitlements')
      .select('id, discipline, granted_by_partner, revoked_at')
      .eq('candidate_id', portfolioId)
      .not('granted_by_partner', 'is', null)
      .gte('revoked_at', since),
    supabaseServer.from('candidate_entitlements').select('discipline').eq('candidate_id', portfolioId).is('revoked_at', null),
  ])
  const stillHeld = new Set((active ?? []).map((r) => r.discipline as string))
  const rows = (revoked ?? []).filter((r) => !stillHeld.has(r.discipline as string))
  if (!rows.length) return []

  const keys = rows.map((r) => `${KEY}:${r.id}`)
  const [{ data: dismissed }, { data: partners }] = await Promise.all([
    supabaseServer.from('system_banner_dismissals').select('banner_key').eq('user_id', ctx.userId).in('banner_key', keys),
    supabaseServer.from('partners').select('id, name').in('id', [...new Set(rows.map((r) => r.granted_by_partner as string))]),
  ])
  const gone = new Set((dismissed ?? []).map((d) => d.banner_key as string))
  const nameOf = new Map((partners ?? []).map((p) => [p.id as string, p.name as string]))

  const byPartner = new Map<string, { keys: string[]; disciplines: Set<string>; latest: string }>()
  for (const r of rows) {
    const key = `${KEY}:${r.id}`
    if (gone.has(key)) continue
    const pid = r.granted_by_partner as string
    if (!nameOf.has(pid)) continue
    const g = byPartner.get(pid) ?? { keys: [], disciplines: new Set<string>(), latest: '' }
    g.keys.push(key)
    g.disciplines.add(disciplineLabel(r.discipline as string))
    if ((r.revoked_at as string) > g.latest) g.latest = r.revoked_at as string
    byPartner.set(pid, g)
  }

  return [...byPartner.entries()].map(([pid, g]) => {
    const names = [...g.disciplines].sort()
    const many = names.length > 1
    return {
      id: `sys:${KEY}:${pid}`,
      system: true,
      keys: g.keys,
      title: `Your access to ${list(names)} through ${nameOf.get(pid)} has ended`,
      body: `You can't start new simulations in ${many ? 'these disciplines' : 'this discipline'} through your programme. Results, credentials and portfolio evidence you have already earned are kept.`,
      severity: 'warning',
      kind: 'general',
      ctaLabel: 'See what you can take',
      ctaUrl: '/simulations',
      windowStartsAt: null,
      windowEndsAt: null,
      endsAt: new Date(Date.parse(g.latest) + WINDOW_DAYS * 86_400_000).toISOString(),
      dismissible: true,
    }
  })
}

/** Dismiss a system banner for this viewer. The keys are worked out again
 *  on the server, so a client can only dismiss what it is actually shown. */
export async function dismissSystemBanner(ctx: { userId: string; role: string }, id: string): Promise<{ ok: boolean; status: number }> {
  const banners = await partnerAccessEnded(ctx)
  const b = banners.find((x) => x.id === id)
  if (!b) return { ok: false, status: 404 }
  const { error } = await supabaseServer
    .from('system_banner_dismissals')
    .upsert(b.keys.map((banner_key) => ({ user_id: ctx.userId, banner_key })), { onConflict: 'user_id,banner_key', ignoreDuplicates: true })
  return error ? { ok: false, status: 500 } : { ok: true, status: 200 }
}
