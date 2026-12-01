'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'

/** The candidate's CURRENT result for a simulation — their latest attempt
 *  (a retake overrides earlier ones; see lib/portfolio/highestVerdictBand.ts latestResult). */
export type MyAttempt = {
  simulationSlug: string
  sessionId: string
  verdictBand: string
  overallScore: number | null
  evaluatedAt: string
  attemptCount: number
  hasCredential: boolean
}

// One fetch shared by every SimulationCard on the grid. Short TTL so that
// client-side navigation back to the grid after an attempt sees fresh data.
const CACHE_TTL_MS = 15_000
let cache: Promise<Map<string, MyAttempt>> | null = null
let cachedAt = 0

async function fetchAttempts(): Promise<Map<string, MyAttempt>> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const out = new Map<string, MyAttempt>()
  if (!user) return out

  const [{ data: evals }, { data: creds }] = await Promise.all([
    supabase
      .from('evaluation_results')
      .select('session_id, simulation_slug, verdict_band, overall_score, evaluated_at')
      .eq('user_id', user.id)
      .order('evaluated_at', { ascending: false }),
    supabase
      .from('credential_issuances')
      .select('simulation_id, status')
      .eq('candidate_user_id', user.id),
  ])

  const issued = new Set((creds ?? []).filter((c) => c.status === 'issued').map((c) => c.simulation_id as string))

  for (const e of evals ?? []) {
    const slug = e.simulation_slug as string
    const existing = out.get(slug)
    if (existing) {
      existing.attemptCount += 1 // rows are newest-first, so the first one seen is current
      continue
    }
    out.set(slug, {
      simulationSlug: slug,
      sessionId: e.session_id as string,
      verdictBand: e.verdict_band as string,
      overallScore: (e.overall_score as number | null) ?? null,
      evaluatedAt: e.evaluated_at as string,
      attemptCount: 1,
      hasCredential: issued.has(slug),
    })
  }
  return out
}

export function useMyAttempt(simulationSlug: string): { attempt: MyAttempt | null; loading: boolean } {
  const [state, setState] = useState<{ attempt: MyAttempt | null; loading: boolean }>({
    attempt: null,
    loading: true,
  })

  useEffect(() => {
    let cancelled = false
    if (!cache || Date.now() - cachedAt > CACHE_TTL_MS) {
      cache = fetchAttempts().catch(() => new Map<string, MyAttempt>())
      cachedAt = Date.now()
    }
    cache.then((map) => {
      if (!cancelled) setState({ attempt: map.get(simulationSlug) ?? null, loading: false })
    })
    return () => {
      cancelled = true
    }
  }, [simulationSlug])

  return state
}

/** Drop the cached attempts (e.g. after sign-in/out) so the next mount refetches. */
export function resetMyAttemptsCache() {
  cache = null
}
