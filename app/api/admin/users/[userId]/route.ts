import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/auth/permissions'
import { AdminError, deleteUser, setUserSuspended, updateUser, type UserUpdate } from '@/lib/admin/manage'

export const runtime = 'nodejs'

function fail(err: unknown) {
  if (err instanceof AdminError) return NextResponse.json({ error: err.message }, { status: err.status })
  if (err instanceof Error && err.message === 'Forbidden') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  console.error('[api/admin/users]', err)
  return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
}

/**
 * PATCH /api/admin/users/[userId]
 * Body (all optional): { fullName, email, role, partnerId, suspended }
 * Admins with canManageUsers, or super admins. Nobody can act on themselves;
 * only super admins can act on / grant super admin.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ userId: string }> }) {
  try {
    const actor = await requireAdmin()
    const { userId } = await params
    const body = (await request.json().catch(() => null)) as (UserUpdate & { suspended?: boolean }) | null
    if (!body || typeof body !== 'object') return NextResponse.json({ error: 'invalid request body' }, { status: 400 })

    const { suspended, ...update } = body
    const hasUpdate = ['fullName', 'email', 'role', 'partnerId'].some(k => k in update)
    if (!hasUpdate && typeof suspended !== 'boolean') {
      return NextResponse.json({ error: 'no fields to update' }, { status: 400 })
    }
    if (hasUpdate) await updateUser(actor, userId, update)
    if (typeof suspended === 'boolean') await setUserSuspended(actor, userId, suspended)
    return NextResponse.json({ success: true })
  } catch (err) {
    return fail(err)
  }
}

/** DELETE /api/admin/users/[userId] — permanently deletes the account and everything it owns. */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ userId: string }> }) {
  try {
    const actor = await requireAdmin()
    const { userId } = await params
    await deleteUser(actor, userId)
    return NextResponse.json({ success: true })
  } catch (err) {
    return fail(err)
  }
}
