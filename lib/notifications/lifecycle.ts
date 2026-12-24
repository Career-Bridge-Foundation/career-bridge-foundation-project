import { supabaseServer } from '@/lib/supabase/server'
import { notify } from './notify'
import { disciplineLabel, userIdsForPortfolios } from './context'

// Spec 23 Slice 2 helpers for events raised from more than one route.

/**
 * access.discipline_removed (AC17): one notification per affected candidate,
 * listing every discipline they lost in this change, and saying so if they
 * had a simulation in progress in one of them.
 *
 * `rows` are the revoked candidate_entitlements (candidate_id is the
 * portfolio id). `changeId` identifies this one change for the dedupe key.
 */
export async function notifyDisciplinesRemoved(args: {
  partnerId: string
  rows: { candidate_id: string; discipline: string }[]
  changeId: string
}): Promise<number> {
  if (!args.rows.length) return 0
  const byCandidate = new Map<string, Set<string>>()
  for (const r of args.rows) {
    if (!byCandidate.has(r.candidate_id)) byCandidate.set(r.candidate_id, new Set())
    byCandidate.get(r.candidate_id)!.add(r.discipline)
  }
  const userByPortfolio = await userIdsForPortfolios([...byCandidate.keys()])

  const userIds = [...userByPortfolio.values()]
  const { data: sessions } = userIds.length
    ? await supabaseServer
        .from('simulation_sessions')
        .select('user_id, discipline')
        .in('user_id', userIds)
        .eq('status', 'in_progress')
    : { data: [] as { user_id: string; discipline: string }[] }
  const inProgress = new Set((sessions ?? []).map((s) => `${s.user_id}:${s.discipline}`))

  let sent = 0
  await Promise.all(
    [...byCandidate.entries()].map(async ([portfolioId, removed]) => {
      const userId = userByPortfolio.get(portfolioId)
      if (!userId) return
      const slugs = [...removed]
      const result = await notify({
        eventKey: 'access.discipline_removed',
        recipients: [{ userId }],
        partnerId: args.partnerId,
        subject: { type: 'portfolio', id: portfolioId },
        payload: {
          disciplines: slugs.map(disciplineLabel),
          hadInProgress: slugs.some((d) => inProgress.has(`${userId}:${d}`)),
        },
        dedupeKey: `access.discipline_removed:${args.changeId}:${portfolioId}`,
      })
      if (result.eventId) sent++
    }),
  )
  return sent
}

const ROLE_LABEL: Record<string, string> = { partner: 'Partner Admin', mentor: 'Mentor' }
export const teamRoleLabel = (role: string) => ROLE_LABEL[role] ?? role.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())

/** A person's name for partner admins' inboxes: full name, else email. */
export async function memberDisplayName(userId: string, email?: string | null): Promise<string> {
  const { data } = await supabaseServer.from('profiles').select('full_name').eq('id', userId).maybeSingle()
  return ((data?.full_name as string | null) ?? '').trim() || email || 'A team member'
}

/**
 * partner.team_member_joined / partner.team_member_removed to the partner's
 * other admins (never the member themselves, nor the admin who acted).
 */
export async function notifyPartnerTeamChange(args: {
  eventKey: 'partner.team_member_joined' | 'partner.team_member_removed'
  partnerId: string
  memberUserId: string
  memberName: string
  role: string
  actorUserId?: string | null
  changeId: string
}): Promise<void> {
  const { data } = await supabaseServer.from('user_roles').select('user_id').eq('role', 'partner').eq('partner_id', args.partnerId)
  const admins = [...new Set((data ?? []).map((r) => r.user_id as string))].filter(
    (id) => id !== args.memberUserId && id !== args.actorUserId,
  )
  if (!admins.length) return
  await notify({
    eventKey: args.eventKey,
    recipients: admins.map((userId) => ({ userId })),
    partnerId: args.partnerId,
    actorUserId: args.actorUserId ?? null,
    subject: { type: 'user', id: args.memberUserId },
    payload: { memberName: args.memberName, roleLabel: teamRoleLabel(args.role) },
    dedupeKey: `${args.eventKey}:${args.changeId}`,
  })
}
