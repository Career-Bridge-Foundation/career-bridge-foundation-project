import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/auth/permissions'
import { resolveBrand } from '@/lib/notifications/brand'
import { renderPreview } from '@/lib/notifications/preview'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** GET /api/admin/notifications/preview?event=<key>: an email template with
 *  made-up data, for the registry viewer (Spec 23 16.3). Sends nothing. */
export async function GET(req: NextRequest) {
  try {
    await requireAdmin()
  } catch {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const email = renderPreview(req.nextUrl.searchParams.get('event') ?? '', await resolveBrand(null))
  if (!email) return NextResponse.json({ error: 'no email preview for this event' }, { status: 404 })
  return new NextResponse(email.html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      // Email HTML on our own origin: no scripts, no access to the session.
      'content-security-policy': 'sandbox allow-popups allow-popups-to-escape-sandbox',
    },
  })
}
