import { supabaseServer } from '@/lib/supabase/server'

function isProfileIncomplete(fullName: string | null | undefined): boolean {
  if (!fullName) return true
  const t = fullName.trim()
  return t === '' || t === 'Career Bridge Candidate'
}

/**
 * Where a signed-in user lands when no explicit destination was given:
 * their role's dashboard, onboarding for candidates with an incomplete
 * profile, otherwise home. Returns a PATH (no origin).
 *
 * Shared by /auth/callback and /api/auth/update-password so a password
 * reset finishes in the same place a normal sign-in would.
 *
 * Service-role read: callers run right after exchangeCodeForSession/verifyOtp
 * (or a password update), and a per-request cookie client can hit an
 * RLS/session-propagation timing gap at that boundary. These are plain reads
 * keyed by an already-verified userId.
 */
export async function roleLandingPath(userId: string): Promise<string> {
  const { data: roleRow } = await supabaseServer
    .from('user_roles')
    .select('role')
    .eq('user_id', userId)
    .maybeSingle()

  const role = roleRow?.role ?? 'candidate'
  if (role === 'reviewer') return '/reviewer'
  if (role === 'partner') return '/partner'
  if (role === 'mentor') return '/mentor'
  if (role === 'admin' || role === 'super_admin' || role === 'content_developer') {
    return '/admin'
  }

  // Candidates: send incomplete profiles to onboarding before the dashboard
  const { data: profile } = await supabaseServer
    .from('profiles')
    .select('full_name')
    .eq('id', userId)
    .maybeSingle()
  if (isProfileIncomplete(profile?.full_name)) {
    return '/account/profile?onboarding=1'
  }

  return '/'
}
