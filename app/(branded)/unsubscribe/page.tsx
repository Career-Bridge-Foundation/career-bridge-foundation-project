import { CATEGORIES, isCategoryKey, isMandatory } from '@/lib/notifications/categories'
import { verifyUnsubscribeToken } from '@/lib/notifications/unsubscribe'
import { PREFERENCES_PATH } from '@/lib/notifications/consoles'
import { UnsubscribeConfirm } from './_confirm'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Unsubscribe', robots: { index: false } }

// Spec 23 section 8.3: the page behind the footer "Unsubscribe" link. No
// login. Opening it changes nothing (mail scanners prefetch links); the
// person confirms with one button, which POSTs to /api/unsubscribe.
export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams
  const claims = verifyUnsubscribeToken(token)
  const category = claims && isCategoryKey(claims.category) ? claims.category : null

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-16">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        {!category || !token ? (
          <>
            <h1 className="text-xl font-bold text-navy">This link isn&apos;t valid</h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              The unsubscribe link may be incomplete or changed. Copy the whole link from the email, or sign in and
              manage your email choices in notification settings.
            </p>
            <a href={PREFERENCES_PATH} className="mt-6 inline-block text-sm font-semibold text-navy underline underline-offset-2">
              Notification settings
            </a>
          </>
        ) : isMandatory(category, 'email') ? (
          <>
            <h1 className="text-xl font-bold text-navy">These emails are required</h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              {CATEGORIES[category].label} emails keep your account secure, so they can&apos;t be switched off.
            </p>
          </>
        ) : (
          <UnsubscribeConfirm
            token={token}
            label={CATEGORIES[category].label}
            isAccount={claims!.recipient.kind === 'user'}
            settingsHref={PREFERENCES_PATH}
          />
        )}
      </div>
    </main>
  )
}
