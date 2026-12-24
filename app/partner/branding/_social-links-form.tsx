'use client'
import { useState } from 'react'
import {
  SOCIAL_PLATFORMS,
  normaliseSocialUrl,
  type PartnerSocialLinks,
  type SocialPlatform,
} from '@/lib/partners/socialLinks'

const PLACEHOLDERS: Record<SocialPlatform, string> = {
  website: 'https://www.example.org',
  linkedin: 'https://www.linkedin.com/company/…',
  instagram: 'https://www.instagram.com/…',
  facebook: 'https://www.facebook.com/…',
  x: 'https://x.com/…',
  tiktok: 'https://www.tiktok.com/@…',
  youtube: 'https://www.youtube.com/@…',
}

/**
 * Edits the partner's social links. Each platform maps to its own icon in the
 * branded footer (components/layout/Footer.tsx); empty fields are hidden there.
 */
export function SocialLinksForm({ initial }: { initial: PartnerSocialLinks }) {
  const [values, setValues] = useState<Record<SocialPlatform, string>>(
    () =>
      Object.fromEntries(SOCIAL_PLATFORMS.map((p) => [p.key, initial[p.key] ?? ''])) as Record<
        SocialPlatform,
        string
      >,
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const invalid = SOCIAL_PLATFORMS.filter((p) => {
    const v = values[p.key].trim()
    return v !== '' && !normaliseSocialUrl(v)
  }).map((p) => p.key)

  async function handleSave() {
    setError(null)
    setSaved(false)
    if (invalid.length) return
    setSaving(true)
    try {
      const res = await fetch('/api/partner/branding', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          social_links: Object.fromEntries(SOCIAL_PLATFORMS.map((p) => [p.key, values[p.key].trim()])),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) setError(data?.error ?? 'Could not save social links.')
      else setSaved(true)
    } catch {
      setError('Network error — please try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
      {SOCIAL_PLATFORMS.map((p) => {
        const isInvalid = invalid.includes(p.key)
        return (
          <label key={p.key} className="block">
            <span className="mb-1 block text-xs font-medium text-slate-700">{p.label}</span>
            <input
              type="url"
              inputMode="url"
              value={values[p.key]}
              onChange={(e) => {
                setSaved(false)
                setValues((v) => ({ ...v, [p.key]: e.target.value }))
              }}
              placeholder={PLACEHOLDERS[p.key]}
              className={`w-full rounded-md border px-3 py-2 text-sm ${
                isInvalid ? 'border-red-300 bg-red-50' : 'border-slate-300'
              }`}
            />
            {isInvalid && (
              <span className="mt-1 block text-xs text-red-600">Use a full link starting with https://</span>
            )}
          </label>
        )
      })}

      {error && <p className="text-sm text-red-600">{error}</p>}
      {saved && (
        <p className="text-sm text-emerald-700">Saved. Changes can take up to a minute to appear on your branded pages.</p>
      )}

      <button
        type="button"
        onClick={handleSave}
        disabled={saving || invalid.length > 0}
        className="rounded-md bg-navy px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
      >
        {saving ? 'Saving…' : 'Save social links'}
      </button>
    </div>
  )
}
