'use client'

import {
  Activity, Award, BarChart3, Bell, Building2, ClipboardList, Clock, CreditCard, FileText,
  Inbox, KeyRound, Megaphone, MessageSquare, Share2, ShieldAlert, ThumbsUp, TriangleAlert,
  type LucideIcon,
} from 'lucide-react'
import { formatDistanceToNowStrict, isToday } from 'date-fns'
import { CATEGORIES, isCategoryKey, type CategoryKey } from '@/lib/notifications/categories'

export type InboxItem = {
  id: string
  event_key: string
  category: string
  title: string
  body: string | null
  action_url: string | null
  severity: 'info' | 'warning' | 'critical'
  collapse_count: number
  read_at: string | null
  archived_at: string | null
  created_at: string
}

const ICONS: Record<CategoryKey, LucideIcon> = {
  account_access: KeyRound,
  security: ShieldAlert,
  legal: FileText,
  payments: CreditCard,
  simulation_progress: Activity,
  results_and_credentials: Award,
  mentoring: MessageSquare,
  reminders: Clock,
  portfolio_sharing: Share2,
  recommendations: ThumbsUp,
  review_queue: ClipboardList,
  partner_operations: Building2,
  partner_digest: BarChart3,
  platform_operations: TriangleAlert,
  announcements: Megaphone,
  digests: Inbox,
}

export function categoryIcon(category: string): LucideIcon {
  return isCategoryKey(category) ? ICONS[category] : Bell
}

export function categoryLabel(category: string): string {
  return isCategoryKey(category) ? CATEGORIES[category].label : 'Notification'
}

export function relativeTime(iso: string): string {
  const d = new Date(iso)
  const secs = (Date.now() - d.getTime()) / 1000
  if (secs < 60) return 'Just now'
  return `${formatDistanceToNowStrict(d)} ago`
}

export function groupLabel(iso: string): 'Today' | 'Earlier' {
  return isToday(new Date(iso)) ? 'Today' : 'Earlier'
}

/** Accent for the category label: amber for security and warnings, red for critical. */
export function toneClass(item: Pick<InboxItem, 'category' | 'severity'>): string {
  if (item.severity === 'critical') return 'text-red-700'
  if (item.category === 'security' || item.severity === 'warning') return 'text-amber-700'
  return 'text-teal'
}

export async function markRead(id: string): Promise<boolean> {
  const res = await fetch(`/api/notifications/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ read: true }),
  }).catch(() => null)
  return !!res?.ok
}

export async function markAllRead(): Promise<boolean> {
  const res = await fetch('/api/notifications/read-all', { method: 'POST' }).catch(() => null)
  return !!res?.ok
}

export async function setArchived(id: string, archived: boolean): Promise<boolean> {
  const res = await fetch(`/api/notifications/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ archived }),
  }).catch(() => null)
  return !!res?.ok
}
