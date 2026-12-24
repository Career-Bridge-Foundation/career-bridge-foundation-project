import { NextRequest, NextResponse } from 'next/server'
import { supabaseServer } from '@/lib/supabase/server'
import { CATEGORIES, isCategoryKey, isMandatory } from '@/lib/notifications/categories'
import { addSuppression } from '@/lib/notifications/suppression'
import { verifyUnsubscribeToken } from '@/lib/notifications/unsubscribe'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * One-click unsubscribe (Spec 23 section 8.3). No login: the signed token
 * names the recipient and category.
 *
 * GET  ?token=…  describes what the token would do. Never changes anything,
 *                because mail scanners prefetch links.
 * POST ?token=…  unsubscribes. This is the RFC 8058 List-Unsubscribe-Post
 *                target (body "List-Unsubscribe=One-Click"), and what the
 *                /unsubscribe page calls. Also accepts JSON { token }.
 */
function describe(token: string | null) {
  const claims = verifyUnsubscribeToken(token)
  if (!claims || !isCategoryKey(claims.category)) return null
  return {
    claims,
    category: claims.category,
    label: CATEGORIES[claims.category].label,
    mandatory: isMandatory(claims.category, 'email'),
  }
}

export async function GET(req: NextRequest) {
  const d = describe(req.nextUrl.searchParams.get('token'))
  if (!d) return NextResponse.json({ valid: false }, { status: 400 })
  return NextResponse.json({ valid: true, category: d.category, label: d.label, mandatory: d.mandatory })
}

async function tokenFrom(req: NextRequest): Promise<string | null> {
  const fromQuery = req.nextUrl.searchParams.get('token')
  if (fromQuery) return fromQuery
  if ((req.headers.get('content-type') ?? '').includes('application/json')) {
    const body = (await req.json().catch(() => null)) as { token?: unknown } | null
    return typeof body?.token === 'string' ? body.token : null
  }
  return null
}

export async function POST(req: NextRequest) {
  const d = describe(await tokenFrom(req))
  if (!d) return NextResponse.json({ error: 'invalid or tampered link' }, { status: 400 })
  if (d.mandatory) {
    return NextResponse.json({ error: `${d.label} emails are required for your account and cannot be switched off` }, { status: 400 })
  }

  try {
    if (d.claims.recipient.kind === 'user') {
      const { error } = await supabaseServer.from('notification_preferences').upsert(
        {
          user_id: d.claims.recipient.userId,
          category: d.category,
          channel: 'email',
          enabled: false,
          digest: 'immediate',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,category,channel' },
      )
      // A deleted account's preference row can't be written (FK); there is
      // nothing left to unsubscribe in that case.
      if (error && error.code !== '23503') throw new Error(error.message)
    } else {
      await addSuppression({
        emailHash: d.claims.recipient.emailHash,
        scope: 'category',
        reason: 'unsubscribe',
        category: d.category,
      })
    }
  } catch (err) {
    console.error('[unsubscribe] failed', err)
    return NextResponse.json({ error: 'could not unsubscribe, please try again' }, { status: 500 })
  }

  return NextResponse.json({ success: true, category: d.category, label: d.label })
}
