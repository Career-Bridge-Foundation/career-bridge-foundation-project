// Candidate-facing verdict colours — the palette the results page uses for
// its verdict-band track and headline verdict. Shared so other candidate
// surfaces (e.g. the completed badge on SimulationCard) match the results page.
//
// Separate from lib/verdict-bands.ts (partner-console palette) on purpose.
// Accepts both label sets: evaluation_results can store "Pass with Merit"
// (Vocabulary B) or "Merit" (Vocabulary A).

export const RESULT_VERDICT_COLORS = {
  'Did Not Pass': '#EF4444',
  Borderline: '#F59E0B',
  Pass: '#3B82F6',
  Merit: '#10B981',
  Distinction: '#003359',
} as const

const FALLBACK = '#94A3B8'

/** Results-page hex colour for a verdict band; slate fallback for unknown. */
export function resultVerdictColor(band: string | null | undefined): string {
  if (!band) return FALLBACK
  const key = band === 'Pass with Merit' ? 'Merit' : band
  return RESULT_VERDICT_COLORS[key as keyof typeof RESULT_VERDICT_COLORS] ?? FALLBACK
}
