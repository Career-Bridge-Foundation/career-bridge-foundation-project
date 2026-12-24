// Spec 23 section 6.1: preference categories. A category is the unit a
// person switches on or off per channel. Mandatory channels cannot be
// switched off (section 3, decision 8).

export type Channel = 'in_app' | 'email' | 'push'
export const CHANNELS: Channel[] = ['in_app', 'email', 'push']

export type AudienceRole =
  | 'candidate'
  | 'mentor'
  | 'reviewer'
  | 'content_developer'
  | 'partner'
  | 'admin'
  | 'super_admin'

const ALL_ROLES: AudienceRole[] = [
  'candidate', 'mentor', 'reviewer', 'content_developer', 'partner', 'admin', 'super_admin',
]

export type CategoryKey =
  | 'account_access'
  | 'security'
  | 'legal'
  | 'payments'
  | 'simulation_progress'
  | 'results_and_credentials'
  | 'mentoring'
  | 'reminders'
  | 'portfolio_sharing'
  | 'recommendations'
  | 'review_queue'
  | 'partner_operations'
  | 'partner_digest'
  | 'platform_operations'
  | 'announcements'
  | 'digests'

export type CategoryDef = {
  key: CategoryKey
  /** Label shown to the user. */
  label: string
  /** One-line explanation for the preference centre. */
  description: string
  audience: AudienceRole[]
  /** Channels this category can use at all. */
  channels: Channel[]
  mandatory: Channel[]
  defaultOn: Channel[]
  /** Whether the preference centre offers a digest choice for email. */
  digestable: boolean
  /** Email timing when the person hasn't chosen (section 6.1), e.g. the
   *  review queue arrives as a daily summary. Unset = straight away. */
  defaultDigest?: 'daily' | 'weekly'
  /** Inbox retention in days (section 10.2). */
  retentionDays: number
}

const DAYS_180 = 180
const MONTHS_13 = 396

export const CATEGORIES: Record<CategoryKey, CategoryDef> = {
  account_access: {
    key: 'account_access',
    label: 'Account and access',
    description: 'Invitations, welcome, access granted or removed.',
    audience: ALL_ROLES,
    channels: ['in_app', 'email'],
    mandatory: ['in_app', 'email'],
    defaultOn: ['in_app', 'email'],
    digestable: false,
    retentionDays: DAYS_180,
  },
  security: {
    key: 'security',
    label: 'Security',
    description: 'Sign-ins, password, email and role changes.',
    audience: ALL_ROLES,
    channels: ['in_app', 'email'],
    mandatory: ['in_app', 'email'],
    defaultOn: ['in_app', 'email'],
    digestable: false,
    retentionDays: MONTHS_13,
  },
  legal: {
    key: 'legal',
    label: 'Terms and policies',
    description: 'Copies of terms you accept and new versions.',
    audience: ALL_ROLES,
    channels: ['in_app', 'email'],
    mandatory: ['in_app', 'email'],
    defaultOn: ['in_app', 'email'],
    digestable: false,
    retentionDays: MONTHS_13,
  },
  payments: {
    key: 'payments',
    label: 'Purchases and credits',
    description: 'Purchase outcomes and credits added.',
    audience: ['candidate'],
    channels: ['in_app', 'email'],
    mandatory: ['in_app', 'email'],
    defaultOn: ['in_app', 'email'],
    digestable: false,
    retentionDays: DAYS_180,
  },
  simulation_progress: {
    key: 'simulation_progress',
    label: 'Simulation progress',
    description: 'Submission received, evaluation problems.',
    audience: ['candidate'],
    channels: ['in_app', 'email', 'push'],
    mandatory: [],
    defaultOn: ['in_app'],
    digestable: false,
    retentionDays: DAYS_180,
  },
  results_and_credentials: {
    key: 'results_and_credentials',
    label: 'Results and credentials',
    description: 'Results ready, credentials issued or replaced, debriefs.',
    audience: ['candidate'],
    channels: ['in_app', 'email', 'push'],
    mandatory: [],
    defaultOn: ['in_app', 'email', 'push'],
    digestable: false,
    retentionDays: DAYS_180,
  },
  mentoring: {
    key: 'mentoring',
    label: 'Mentor feedback',
    description: 'Comments and notes your mentor shares.',
    audience: ['candidate'],
    channels: ['in_app', 'email', 'push'],
    mandatory: [],
    defaultOn: ['in_app', 'email', 'push'],
    digestable: true,
    retentionDays: DAYS_180,
  },
  reminders: {
    key: 'reminders',
    label: 'Reminders',
    description: 'Unused credits and unfinished simulations. Two reminders at most.',
    audience: ['candidate'],
    channels: ['in_app', 'email'],
    mandatory: [],
    defaultOn: ['in_app', 'email'],
    digestable: false,
    retentionDays: DAYS_180,
  },
  portfolio_sharing: {
    key: 'portfolio_sharing',
    label: 'Portfolio sharing',
    description: 'Prompts to share your portfolio after a milestone. In the app only.',
    audience: ['candidate'],
    // Section 13.4 rule 2: email is never offered while age is unknown
    // (decision D4), so it is in-app only for everyone. Add 'email' back
    // (off by default, 13.3.1) once age is captured and counsel confirms D3.
    channels: ['in_app'],
    mandatory: [],
    defaultOn: ['in_app'],
    digestable: false,
    retentionDays: DAYS_180,
  },
  recommendations: {
    key: 'recommendations',
    label: 'Recommendations',
    description: 'Requests, replies and new recommendations.',
    audience: ['candidate'],
    channels: ['in_app', 'email'],
    mandatory: [],
    defaultOn: ['in_app', 'email'],
    digestable: false,
    retentionDays: DAYS_180,
  },
  review_queue: {
    key: 'review_queue',
    label: 'Review work',
    description: 'Submissions and content waiting for your review.',
    // Admins approve and publish simulations, so they get content workflow
    // notices too and need to be able to control them (Slice 4).
    audience: ['mentor', 'reviewer', 'content_developer', 'admin', 'super_admin'],
    channels: ['in_app', 'email', 'push'],
    mandatory: [],
    defaultOn: ['in_app', 'email', 'push'],
    digestable: true,
    defaultDigest: 'daily',
    retentionDays: DAYS_180,
  },
  partner_operations: {
    key: 'partner_operations',
    label: 'Programme operations',
    description: 'Credits, codes, invites and payments for your programme.',
    audience: ['partner'],
    // Push only for partner.allocation_exhausted (section 12.6), off
    // until the partner admin turns it on.
    channels: ['in_app', 'email', 'push'],
    mandatory: [],
    defaultOn: ['in_app', 'email'],
    digestable: true,
    retentionDays: DAYS_180,
  },
  partner_digest: {
    key: 'partner_digest',
    label: 'Programme summary',
    description: 'A weekly summary of your programme by email.',
    audience: ['partner'],
    channels: ['email'],
    mandatory: [],
    defaultOn: ['email'],
    digestable: false,
    retentionDays: DAYS_180,
  },
  platform_operations: {
    key: 'platform_operations',
    label: 'Platform alerts',
    description: 'Delivery failures, deliverability and other platform health alerts.',
    audience: ['admin', 'super_admin'],
    channels: ['in_app', 'email', 'push'],
    mandatory: ['in_app'],
    defaultOn: ['in_app', 'email'],
    digestable: false,
    retentionDays: DAYS_180,
  },
  announcements: {
    key: 'announcements',
    label: 'Product news',
    description: 'New simulations and platform updates. In-app only.',
    audience: ALL_ROLES,
    channels: ['in_app'],
    mandatory: [],
    defaultOn: ['in_app'],
    digestable: false,
    retentionDays: DAYS_180,
  },
  // Slice 3: the daily and weekly summary emails themselves. Not shown in
  // the preference centre (no audience): a person chooses digests per
  // category there. Its own category so that unsubscribing from a summary
  // email stops summaries, not the underlying in-app items.
  digests: {
    key: 'digests',
    label: 'Summary',
    description: 'Daily and weekly summary emails.',
    audience: [],
    channels: ['email'],
    mandatory: [],
    defaultOn: ['email'],
    digestable: false,
    retentionDays: DAYS_180,
  },
}

export function isMandatory(category: CategoryKey, channel: Channel): boolean {
  return CATEGORIES[category].mandatory.includes(channel)
}

export function categoriesForRole(role: string): CategoryDef[] {
  return Object.values(CATEGORIES).filter((c) => c.audience.includes(role as AudienceRole))
}

export function isCategoryKey(v: unknown): v is CategoryKey {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(CATEGORIES, v)
}
