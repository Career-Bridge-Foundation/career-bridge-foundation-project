import { createHash } from 'crypto'
import { supabaseServer } from '@/lib/supabase/server'

// Spec 23 section 9.3: suppression. Addresses are stored only as a SHA-256
// hash of the lower-cased, trimmed address.
//   hard_bounce, manual, account_deleted (global): no email at all, mandatory included.
//   complaint (global): no non-mandatory email.
//   unsubscribe (category): no non-mandatory email in that category.

export type SuppressionReason = 'hard_bounce' | 'complaint' | 'unsubscribe' | 'manual' | 'account_deleted'
export type SuppressionScope = 'global' | 'category' | 'requester'

export function hashEmail(email: string): string {
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex')
}

type ActiveRow = { scope: SuppressionScope; category: string | null; reason: SuppressionReason }

export async function checkSuppression(args: {
  email: string
  category: string
  mandatory: boolean
}): Promise<{ suppressed: false } | { suppressed: true; reason: SuppressionReason }> {
  const { data, error } = await supabaseServer
    .from('email_suppressions')
    .select('scope, category, reason')
    .eq('email_hash', hashEmail(args.email))
    .is('lifted_at', null)
  if (error) throw new Error(`checkSuppression: ${error.message}`)

  for (const row of (data ?? []) as ActiveRow[]) {
    if (row.scope === 'global' && ['hard_bounce', 'manual', 'account_deleted'].includes(row.reason)) {
      return { suppressed: true, reason: row.reason }
    }
    if (args.mandatory) continue
    if (row.scope === 'global' && row.reason === 'complaint') return { suppressed: true, reason: row.reason }
    if (row.scope === 'category' && row.category === args.category) return { suppressed: true, reason: row.reason }
  }
  return { suppressed: false }
}

export async function addSuppression(args: {
  email?: string
  emailHash?: string
  scope: SuppressionScope
  reason: SuppressionReason
  category?: string | null
}): Promise<void> {
  const email_hash = args.emailHash ?? (args.email ? hashEmail(args.email) : null)
  if (!email_hash) throw new Error('addSuppression: email or emailHash required')

  // The active-row unique index makes a repeat a no-op; check first so a
  // repeat doesn't raise.
  let q = supabaseServer
    .from('email_suppressions')
    .select('id')
    .eq('email_hash', email_hash)
    .eq('scope', args.scope)
    .eq('reason', args.reason)
    .is('lifted_at', null)
  q = args.category ? q.eq('category', args.category) : q.is('category', null)
  const { data: existing } = await q.limit(1)
  if (existing?.length) return

  const { error } = await supabaseServer.from('email_suppressions').insert({
    email_hash,
    scope: args.scope,
    reason: args.reason,
    category: args.category ?? null,
  })
  if (error && error.code !== '23505') throw new Error(`addSuppression: ${error.message}`)
}

export async function liftSuppression(args: { id: string; liftedBy: string; reason: string }): Promise<{ ok: boolean; error?: string }> {
  const { error, count } = await supabaseServer
    .from('email_suppressions')
    .update({ lifted_at: new Date().toISOString(), lifted_by: args.liftedBy, lifted_reason: args.reason }, { count: 'exact' })
    .eq('id', args.id)
    .is('lifted_at', null)
  if (error) return { ok: false, error: error.message }
  if (!count) return { ok: false, error: 'not found or already lifted' }
  return { ok: true }
}
