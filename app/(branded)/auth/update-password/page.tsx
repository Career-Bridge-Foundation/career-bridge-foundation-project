import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { sanitizeNextPath } from '@/lib/auth/sanitizeNextPath'
import { RECOVERY_COOKIE } from '@/lib/auth/passwordRecovery'
import { UpdatePasswordForm } from './UpdatePasswordForm'

/**
 * Final step of the reset-password flow: /auth/reset-password → email →
 * /auth/callback (sets the recovery cookie) → here.
 *
 * Only reachable straight after a recovery link:
 *   - no recovery cookie + signed in  → Account settings (change it there)
 *   - no session (link expired/used)  → request a new reset link
 */
export default async function UpdatePasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const params = await searchParams
  const rawNext = typeof params.next === 'string' ? params.next : null
  const next = sanitizeNextPath(rawNext)

  const cookieStore = await cookies()
  const hasRecovery = cookieStore.get(RECOVERY_COOKIE)?.value === '1'

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) redirect('/auth/reset-password?expired=1')
  if (!hasRecovery) redirect('/account/settings')

  return <UpdatePasswordForm email={user.email ?? null} next={next} />
}
