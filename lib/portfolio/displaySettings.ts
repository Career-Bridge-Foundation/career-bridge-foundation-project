/**
 * Portfolio display settings — portfolio_profiles.display_settings (JSONB).
 *
 * Portfolio-wide controls the candidate sets in /portfolio/edit:
 *   - layout:  how simulations are arranged (independent of the template,
 *              which controls the overall page style)
 *   - show*:   which kinds of content appear at all
 *
 * These sit ON TOP of the per-simulation toggles in
 * portfolio_simulation_visibility: a section switched off here hides that
 * content for every simulation, whatever the per-simulation toggle says.
 *
 * An empty object ({}) — the column default — means "use the defaults", so
 * every existing portfolio renders exactly as before.
 *
 * Enforced server-side in getPortfolioBySlug (the public privacy gate):
 * hidden content is stripped before it reaches the browser.
 */

export const PORTFOLIO_LAYOUTS = ['list', 'grid', 'compact'] as const;
export type PortfolioLayout = (typeof PORTFOLIO_LAYOUTS)[number];

export type PortfolioDisplaySettings = {
  layout: PortfolioLayout;
  /** Verdict bands + scores + written feedback */
  showResults: boolean;
  /** "View Credential" links + the Credentials stat */
  showCertificates: boolean;
  /** Approved debrief reflections (the candidate's thought process) */
  showThoughtProcess: boolean;
  /** Uploaded evidence / links (the candidate's work) */
  showWork: boolean;
  /** The Simulations / Credentials / Disciplines stats row */
  showStats: boolean;
};

export const DEFAULT_DISPLAY_SETTINGS: PortfolioDisplaySettings = {
  layout: 'list',
  showResults: true,
  showCertificates: true,
  showThoughtProcess: true,
  showWork: true,
  showStats: true,
};

const BOOLEAN_KEYS = [
  'showResults',
  'showCertificates',
  'showThoughtProcess',
  'showWork',
  'showStats',
] as const satisfies readonly (keyof PortfolioDisplaySettings)[];

/** Lenient read: fills defaults for anything missing or malformed. */
export function parseDisplaySettings(raw: unknown): PortfolioDisplaySettings {
  const out: PortfolioDisplaySettings = { ...DEFAULT_DISPLAY_SETTINGS };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const obj = raw as Record<string, unknown>;

  if (PORTFOLIO_LAYOUTS.includes(obj.layout as PortfolioLayout)) {
    out.layout = obj.layout as PortfolioLayout;
  }
  for (const key of BOOLEAN_KEYS) {
    if (typeof obj[key] === 'boolean') out[key] = obj[key] as boolean;
  }
  return out;
}

/** Strict write validation for the edit API. */
export function validateDisplaySettings(
  raw: unknown,
): { ok: true; value: PortfolioDisplaySettings } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'display_settings must be an object' };
  }
  const obj = raw as Record<string, unknown>;
  const allowed = new Set<string>(['layout', ...BOOLEAN_KEYS]);
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) return { ok: false, error: `display_settings.${key} is not a known setting` };
  }
  if (obj.layout !== undefined && !PORTFOLIO_LAYOUTS.includes(obj.layout as PortfolioLayout)) {
    return { ok: false, error: `display_settings.layout must be one of: ${PORTFOLIO_LAYOUTS.join(', ')}` };
  }
  for (const key of BOOLEAN_KEYS) {
    if (obj[key] !== undefined && typeof obj[key] !== 'boolean') {
      return { ok: false, error: `display_settings.${key} must be boolean` };
    }
  }
  return { ok: true, value: parseDisplaySettings(obj) };
}
