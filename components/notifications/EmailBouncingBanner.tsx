'use client'

import Link from 'next/link'
import { MailWarning } from 'lucide-react'
import { useNotificationStatus } from './useNotificationStatus'

// Spec 23 section 9.3.2 / AC6: shown when the person's email address hard
// bounced. Every email to it is suppressed, required ones included, until
// the address changes or an admin lifts the suppression.

export function EmailBouncingBanner({ supportHref = '/account/support' }: { supportHref?: string }) {
  const { emailBouncing } = useNotificationStatus()
  if (!emailBouncing) return null
  return (
    <div role="status" className="border-b border-amber-300 bg-amber-50 text-amber-900">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-6 py-3 text-sm">
        <MailWarning size={18} aria-hidden="true" className="flex-shrink-0" />
        <span className="min-w-0 flex-1">
          Emails to your address are bouncing, so we&apos;ve stopped sending them. Update your email address so you
          don&apos;t miss sign-in, security and results emails.
        </span>
        <Link href={supportHref} className="font-semibold underline underline-offset-2">
          Contact support to update it
        </Link>
      </div>
    </div>
  )
}
