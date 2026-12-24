import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requirePartner } from '@/lib/auth/permissions'
import { supabaseServer } from '@/lib/supabase/server'
import { getPartnerSubadmins } from '@/lib/partners/teamMembers'
import { SettingsForm, type ProgrammeSettings } from './_settings-form'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Programme notification settings' }

// Spec 23 section 8.2: programme-level notification settings. Partners can
// switch off reminders and portfolio sharing for their people, pick a
// reminder cadence, set credit alert thresholds and choose which admins get
// programme operations emails. They never see a candidate's own choices,
// and can't switch off required notices. Saves through
// PUT /api/partner/notification-settings.
export default async function ProgrammeNotificationSettingsPage() {
  let ctx
  try {
    ctx = await requirePartner()
  } catch {
    redirect('/auth/login?next=/partner/notifications/settings')
  }
  const partnerId = ctx.partnerId!

  const [{ data: row }, admins] = await Promise.all([
    supabaseServer
      .from('partner_notification_settings')
      .select('disabled_categories, reminder_preset, allocation_thresholds, ops_recipient_user_ids')
      .eq('partner_id', partnerId)
      .maybeSingle(),
    getPartnerSubadmins(partnerId).catch(() => []),
  ])
  const { data: profiles } = admins.length
    ? await supabaseServer.from('profiles').select('id, full_name').in('id', admins.map((a) => a.userId))
    : { data: [] }
  const nameOf = new Map((profiles ?? []).map((p) => [p.id as string, ((p.full_name as string | null) ?? '').trim()]))

  const initial: ProgrammeSettings = {
    disabledCategories: (row?.disabled_categories as string[] | null) ?? [],
    reminderPreset: ((row?.reminder_preset as ProgrammeSettings['reminderPreset'] | null) ?? 'standard'),
    allocationThresholds: (row?.allocation_thresholds as number[] | null) ?? [20, 10],
    opsRecipientUserIds: (row?.ops_recipient_user_ids as string[] | null) ?? [],
  }

  return (
    <div className="space-y-6">
      <header>
        <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-teal">Notifications</p>
        <h1 className="text-2xl font-bold text-navy">Programme notification settings</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">
          These apply to everyone in your programme. Each person can still switch off anything that isn&apos;t required in
          their own settings, and you can&apos;t see their choices. Your own notifications are in{' '}
          <Link href="/account/notifications" className="font-medium text-teal hover:underline">your notification settings</Link>.
        </p>
      </header>
      <SettingsForm
        initial={initial}
        admins={admins.map((a) => ({ userId: a.userId, name: nameOf.get(a.userId) || null, email: a.email, isYou: a.userId === ctx.userId }))}
      />
    </div>
  )
}
