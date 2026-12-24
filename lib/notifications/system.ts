import { supabaseServer } from '@/lib/supabase/server'
import { notify, type Recipient } from './notify'
import { supportContact } from './templates/security'
import type { ContentEventName } from './templates/system'

// Spec 23 Slice 4: suspension notices and the content workflow. Every
// function fails soft: a notice problem never stops the action behind it.

const soft = (tag: string) => (err: unknown) => console.error(`[system-notices] ${tag} failed`, err)

async function displayName(userId: string | null | undefined, fallback = 'An administrator'): Promise<string> {
  if (!userId) return fallback
  const [{ data: profile }, { data: role }] = await Promise.all([
    supabaseServer.from('profiles').select('full_name').eq('id', userId).maybeSingle(),
    supabaseServer.from('user_roles').select('email').eq('user_id', userId).maybeSingle(),
  ])
  return ((profile?.full_name as string | null) ?? '').trim() || (role?.email as string | null) || fallback
}

async function adminUserIds(): Promise<string[]> {
  const { data } = await supabaseServer.from('user_roles').select('user_id').in('role', ['admin', 'super_admin'])
  return [...new Set((data ?? []).map((r) => r.user_id as string))]
}

const bucket = () => Math.floor(Date.now() / 60_000) // one minute: a double click is one event

async function recordSuspensionAction(args: {
  action: 'suspended' | 'restored'
  target: 'user' | 'partner'
  targetId: string
  name: string
  actorUserId: string | null
  affectedUsers?: number
}) {
  const admins = (await adminUserIds()).filter((id) => id !== args.actorUserId)
  if (!admins.length) return
  await notify({
    eventKey: 'ops.suspension_actions',
    recipients: admins.map((userId) => ({ userId })),
    actorUserId: args.actorUserId,
    subject: { type: args.target, id: args.targetId },
    payload: {
      action: args.action,
      target: args.target,
      name: args.name,
      actorName: await displayName(args.actorUserId),
      affectedUsers: args.affectedUsers,
    },
    dedupeKey: `ops.suspension_actions:${args.target}:${args.targetId}:${args.action}:${bucket()}`,
  })
}

// ── Users ────────────────────────────────────────────────────

export async function notifyUserSuspension(args: { userId: string; suspended: boolean; actorUserId: string }): Promise<void> {
  try {
    const support = supportContact().email
    await notify({
      eventKey: args.suspended ? 'access.account_suspended' : 'access.account_restored',
      recipients: [{ userId: args.userId }],
      actorUserId: args.actorUserId,
      subject: { type: 'user', id: args.userId },
      payload: { via: 'platform', supportEmail: support },
      dedupeKey: `access.account_${args.suspended ? 'suspended' : 'restored'}:${args.userId}:${bucket()}`,
    })
    await recordSuspensionAction({
      action: args.suspended ? 'suspended' : 'restored',
      target: 'user',
      targetId: args.userId,
      name: await displayName(args.userId, 'A user'),
      actorUserId: args.actorUserId,
    })
  } catch (err) {
    soft('user suspension')(err)
  }
}

// ── Partners ─────────────────────────────────────────────────

/**
 * Partner suspended or restored: the partner's contact email and partner
 * admins get partner.suspended / restored; mentors (also locked out) get
 * access.account_suspended / restored naming the programme; admins get the
 * record. Only staff whose ban this action placed or lifted are told, so a
 * person an admin suspended separately isn't told they're back.
 */
export async function notifyPartnerSuspension(args: {
  partnerId: string
  suspended: boolean
  actorUserId: string | null
  affectedUserIds: string[]
}): Promise<void> {
  try {
    const { data: partner } = await supabaseServer.from('partners').select('name, contact_email').eq('id', args.partnerId).maybeSingle()
    if (!partner) return
    const partnerName = partner.name as string
    const supportEmail = supportContact().email
    const affected = new Set(args.affectedUserIds)

    const { data: roles } = await supabaseServer.from('user_roles').select('user_id, role, email').eq('partner_id', args.partnerId)
    const admins = (roles ?? []).filter((r) => r.role === 'partner' && affected.has(r.user_id as string))
    const mentors = (roles ?? []).filter((r) => r.role === 'mentor' && affected.has(r.user_id as string))

    const adminEmails = new Set(admins.map((r) => ((r.email as string | null) ?? '').toLowerCase()).filter(Boolean))
    const recipients: Recipient[] = admins.map((r) => ({ userId: r.user_id as string }))
    const contact = ((partner.contact_email as string | null) ?? '').trim().toLowerCase()
    if (contact && !adminEmails.has(contact)) recipients.push({ email: contact, channels: ['email'] })

    const stamp = bucket()
    const action = args.suspended ? 'suspended' : 'restored'
    if (recipients.length) {
      await notify({
        eventKey: args.suspended ? 'partner.suspended' : 'partner.restored',
        recipients,
        actorUserId: args.actorUserId,
        subject: { type: 'partner', id: args.partnerId },
        payload: { partnerName, supportEmail },
        dedupeKey: `partner.${action}:${args.partnerId}:${stamp}`,
      })
    }
    if (mentors.length) {
      await notify({
        eventKey: args.suspended ? 'access.account_suspended' : 'access.account_restored',
        recipients: mentors.map((r) => ({ userId: r.user_id as string })),
        actorUserId: args.actorUserId,
        subject: { type: 'partner', id: args.partnerId },
        payload: { via: 'partner', partnerName, supportEmail },
        dedupeKey: `access.account_${action}:partner:${args.partnerId}:${stamp}`,
      })
    }
    await recordSuspensionAction({
      action,
      target: 'partner',
      targetId: args.partnerId,
      name: partnerName,
      actorUserId: args.actorUserId,
      affectedUsers: affected.size,
    })
  } catch (err) {
    soft('partner suspension')(err)
  }
}

// ── Content workflow ─────────────────────────────────────────

const normDisc = (s: string | null | undefined) =>
  (s ?? '').toLowerCase().replace(/[\s&]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-')

type Sim = { id: string; slug: string; title: string; discipline: string | null; industry: string | null }

async function loadSim(slug: string): Promise<Sim | null> {
  const { data } = await supabaseServer.from('simulations').select('id, slug, title, discipline, industry').eq('slug', slug).maybeSingle()
  if (!data) return null
  return {
    id: data.id as string,
    slug: data.slug as string,
    title: (data.title as string | null) ?? slug,
    discipline: (data.discipline as string | null) ?? null,
    industry: (data.industry as string | null) ?? null,
  }
}

/** Reviewers who can see this simulation: the same rule as the reviewer
 *  routes' canAccess() (assignment by slug, industry or discipline, or a
 *  reviewer discipline). */
async function reviewersFor(sim: Sim): Promise<string[]> {
  const [{ data: disc }, { data: assign }] = await Promise.all([
    supabaseServer.from('reviewer_disciplines').select('reviewer_id, discipline'),
    supabaseServer.from('reviewer_assignments').select('reviewer_id, discipline, industry, slug'),
  ])
  const simDisc = normDisc(sim.discipline)
  const out = new Set<string>()
  for (const a of assign ?? []) {
    if ((a.slug && a.slug === sim.slug) || (a.industry && a.industry === sim.industry) || (a.discipline && simDisc && normDisc(a.discipline as string) === simDisc)) {
      out.add(a.reviewer_id as string)
    }
  }
  for (const d of disc ?? []) if (simDisc && normDisc(d.discipline as string) === simDisc) out.add(d.reviewer_id as string)
  return [...out]
}

/** The content developer who last submitted it for review. simulations has
 *  no submitted_by column, so this reads the activity log. */
async function submitterFor(sim: Sim): Promise<string | null> {
  const { data } = await supabaseServer
    .from('simulation_activity')
    .select('user_email')
    .eq('simulation_id', sim.id)
    .eq('action', 'status_changed')
    .filter('diff->status->>to', 'eq', 'pending_review')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  const email = ((data?.user_email as string | null) ?? '').toLowerCase()
  if (!email) return null
  const { data: role } = await supabaseServer.from('user_roles').select('user_id').ilike('email', email).maybeSingle()
  return (role?.user_id as string | null) ?? null
}

/**
 * submitted_for_review  reviewers for the simulation, and admins
 * approved / rejected / unpublished   the submitter, and the reviewers
 * certified / cert_rejected           the submitter, and admins
 * The person who acted is never told about their own action.
 */
export async function notifyContentEvent(name: ContentEventName, args: {
  slug: string
  actorUserId: string
  note?: string | null
  /** Distinguishes repeats, e.g. a resubmission after a rejection. */
  ref?: string
}): Promise<void> {
  try {
    const sim = await loadSim(args.slug)
    if (!sim) return
    const [reviewers, admins, submitter] = await Promise.all([
      name === 'certified' || name === 'cert_rejected' ? Promise.resolve([] as string[]) : reviewersFor(sim),
      name === 'submitted_for_review' || name === 'certified' || name === 'cert_rejected' ? adminUserIds() : Promise.resolve([] as string[]),
      name === 'submitted_for_review' ? Promise.resolve(null) : submitterFor(sim),
    ])
    const ids = new Set<string>([...reviewers, ...admins, ...(submitter ? [submitter] : [])])
    ids.delete(args.actorUserId)
    if (!ids.size) return
    await notify({
      eventKey: `content.${name}`,
      recipients: [...ids].map((userId) => ({ userId })),
      actorUserId: args.actorUserId,
      subject: { type: 'simulation', id: sim.id },
      payload: { simulationTitle: sim.title, slug: sim.slug, actorName: await displayName(args.actorUserId, 'A reviewer'), note: args.note ?? null },
      dedupeKey: `content.${name}:${sim.id}:${args.ref ?? bucket()}`,
    })
  } catch (err) {
    soft(`content.${name}`)(err)
  }
}

/** A reviewer comment: the submitter and the other reviewers on that
 *  simulation, in-app, collapsed per simulation. */
export async function notifyContentComment(args: { slug: string; reviewerId: string; reviewerLabel?: string | null; commentId: string }): Promise<void> {
  try {
    const sim = await loadSim(args.slug)
    if (!sim) return
    const [reviewers, submitter] = await Promise.all([reviewersFor(sim), submitterFor(sim)])
    const reviewerName = args.reviewerLabel?.trim() || (await displayName(args.reviewerId, 'A reviewer'))
    const base = { simulationTitle: sim.title, slug: sim.slug, reviewerName }
    const others = reviewers.filter((id) => id !== args.reviewerId && id !== submitter)
    if (submitter && submitter !== args.reviewerId) {
      await notify({
        eventKey: 'content.comment_added',
        recipients: [{ userId: submitter }],
        actorUserId: args.reviewerId,
        subject: { type: 'simulation', id: sim.id },
        payload: { ...base, forReviewer: false },
        dedupeKey: `content.comment_added:${args.commentId}:submitter`,
      })
    }
    if (others.length) {
      await notify({
        eventKey: 'content.comment_added',
        recipients: others.map((userId) => ({ userId })),
        actorUserId: args.reviewerId,
        subject: { type: 'simulation', id: sim.id },
        payload: { ...base, forReviewer: true },
        dedupeKey: `content.comment_added:${args.commentId}:reviewers`,
      })
    }
  } catch (err) {
    soft('content.comment_added')(err)
  }
}
