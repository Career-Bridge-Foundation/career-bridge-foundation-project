import { redirect } from 'next/navigation'
import { requireAdmin } from '@/lib/auth/permissions'
import { Suppressions } from './_suppressions'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Email suppressions' }

export default async function SuppressionsPage() {
  try {
    await requireAdmin()
  } catch {
    redirect('/admin')
  }
  return <Suppressions />
}
