// Where each role's inbox lives (Spec 23 section 10.1: an inbox page on
// every console). Client-safe: no server imports.

export function inboxPathForRole(role: string | null | undefined): string {
  switch (role) {
    case 'partner':
      return '/partner/notifications'
    case 'mentor':
      return '/mentor/notifications'
    case 'reviewer':
      return '/reviewer/notifications'
    case 'admin':
    case 'super_admin':
    case 'content_developer':
      return '/admin/notifications'
    default:
      return '/notifications'
  }
}

export const PREFERENCES_PATH = '/account/notifications'
