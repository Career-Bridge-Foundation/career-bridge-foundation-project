/**
 * Password-recovery handoff between /auth/callback and /auth/update-password.
 *
 * When a recovery link is verified, the callback sets RECOVERY_COOKIE
 * (httpOnly, short-lived). /auth/update-password and
 * /api/auth/update-password only accept a new password while it is present,
 * and the API clears it once the password is changed. This keeps the
 * "choose a new password" screen tied to an actual reset link rather than
 * being a second, unprompted password-change form. (Signed-in users change
 * their password from Account → Settings.)
 */
export const RECOVERY_COOKIE = 'cb_pw_recovery'
export const RECOVERY_TTL_SECONDS = 15 * 60

export const UPDATE_PASSWORD_PATH = '/auth/update-password'

export const MIN_PASSWORD_LENGTH = 8

export function recoveryCookieOptions(maxAge: number = RECOVERY_TTL_SECONDS) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge,
  }
}

/** /auth/update-password, carrying the original post-login destination if there was one. */
export function updatePasswordPath(next: string): string {
  return next && next !== '/'
    ? `${UPDATE_PASSWORD_PATH}?next=${encodeURIComponent(next)}`
    : UPDATE_PASSWORD_PATH
}
