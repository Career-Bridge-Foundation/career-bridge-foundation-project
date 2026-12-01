-- ============================================================
-- Migration: 20261201_001_retake_revoke_and_portfolio_display.sql
-- ============================================================
-- 1. Retakes: the latest attempt now overrides earlier ones, and the
--    credential from an earlier attempt is revoked when a retake is
--    evaluated. credential_issuances gains:
--      - 'revoked' as an allowed status
--      - session_id  (which attempt the credential was issued for)
--      - revoked_at  (when it was superseded)
-- 2. Portfolio customisation: portfolio_profiles.display_settings holds
--    the candidate's section toggles + layout. Empty object = defaults.
--
-- Run in Supabase Dashboard → SQL Editor. Production is the source of
-- truth, so the CHECK constraint is dropped by lookup, not by an assumed name.
-- Idempotent: safe to re-run.
-- ============================================================

BEGIN;

-- ── 1. credential_issuances ─────────────────────────────────
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'credential_issuances'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.credential_issuances DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.credential_issuances
  ADD CONSTRAINT credential_issuances_status_check
  CHECK (status IN ('pending', 'issued', 'failed', 'revoked'));

ALTER TABLE public.credential_issuances
  ADD COLUMN IF NOT EXISTS session_id UUID REFERENCES public.simulation_sessions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ;

-- ── 2. portfolio_profiles.display_settings ──────────────────
ALTER TABLE public.portfolio_profiles
  ADD COLUMN IF NOT EXISTS display_settings JSONB NOT NULL DEFAULT '{}'::jsonb;

COMMIT;
