-- ============================================================
-- Spec 23 Slice 4: system notices and announcements.
--
-- Run AFTER 20261224_001 and 20261224_002, in the Supabase Dashboard SQL
-- Editor. Proposal: check against live information_schema before running.
-- Idempotent: safe to run twice. No cron changes: scheduled announcements
-- publish from the existing every-minute dispatch sweep.
--
-- 1. announcements: admin (platform) and partner (Slice 4b) banners plus
--    inbox items, section 11 and schema in section 15.
-- 2. announcement_dismissals: per-user dismissal (AC23).
-- 3. announcement_audit: who created, edited, published, withdrew or
--    removed an announcement. Partner announcements are not pre-approved
--    (decision D6), so this trail plus admin removal is the control.
-- 4. user_known_devices: devices seen per user for security.new_sign_in
--    (AC25). Only a hash of browser family, OS family and country is kept.
-- 5. system_banner_dismissals: per-user dismissal of system banners that
--    aren't authored announcements (section 11.6), e.g. "partner access
--    ended", keyed by what they are about.
-- 6. notifications_purge_expired() also purges old devices, old ended
--    announcements and old system banner dismissals.
-- ============================================================

BEGIN;

-- ── 1. Announcements ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.announcements (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_user_id   uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  -- null = platform announcement (admin); set = written by that partner (4b)
  partner_id       uuid REFERENCES public.partners(id) ON DELETE CASCADE,
  -- { "roles": ["candidate",...], "partner_ids": [uuid,...], "disciplines": [slug,...] }
  -- Empty or missing list = no filter on that dimension. A partner
  -- announcement is always limited to its own partner_id, whatever this says.
  audience         jsonb NOT NULL DEFAULT '{}'::jsonb,
  severity         text NOT NULL DEFAULT 'info' CHECK (severity IN ('info','warning','critical')),
  -- 'maintenance' shows its window in the viewer's timezone (section 11.5).
  kind             text NOT NULL DEFAULT 'general' CHECK (kind IN ('general','maintenance','legal')),
  title            text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  body             text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  cta_label        text CHECK (cta_label IS NULL OR char_length(cta_label) <= 40),
  cta_url          text,
  starts_at        timestamptz NOT NULL,
  ends_at          timestamptz,
  -- maintenance only: the downtime itself, shown in the banner
  window_starts_at timestamptz,
  window_ends_at   timestamptz,
  -- Critical banners can't be dismissed before ends_at, whatever this says.
  dismissible      boolean NOT NULL DEFAULT true,
  -- Email only for critical or legal announcements (section 11.2).
  send_email       boolean NOT NULL DEFAULT false,
  status           text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','scheduled','live','ended','withdrawn')),
  -- Set when the inbox items (and emails) were fanned out, so a re-run of
  -- the publishing sweep doesn't create them twice.
  published_at     timestamptz,
  withdrawn_at     timestamptz,
  withdrawn_by     uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR ends_at > starts_at),
  CHECK (NOT send_email OR severity = 'critical' OR kind = 'legal'),
  CHECK (window_ends_at IS NULL OR window_starts_at IS NULL OR window_ends_at > window_starts_at)
);
-- The sweep: scheduled ones due to go live, live ones due to end.
CREATE INDEX IF NOT EXISTS announcements_due_idx
  ON public.announcements (starts_at) WHERE status = 'scheduled';
CREATE INDEX IF NOT EXISTS announcements_live_idx
  ON public.announcements (ends_at) WHERE status = 'live';
CREATE INDEX IF NOT EXISTS announcements_partner_idx
  ON public.announcements (partner_id, created_at DESC);
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
-- No policies: read and written by the service role through
-- /api/announcements/active, /api/admin/announcements and
-- /api/partner/announcements, which apply the audience rules.

DROP TRIGGER IF EXISTS announcements_touch ON public.announcements;
CREATE TRIGGER announcements_touch
  BEFORE UPDATE ON public.announcements
  FOR EACH ROW EXECUTE FUNCTION public.notification_deliveries_touch();  -- sets updated_at (from 001)

-- ── 2. Dismissals ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.announcement_dismissals (
  announcement_id uuid NOT NULL REFERENCES public.announcements(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  dismissed_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (announcement_id, user_id)
);
CREATE INDEX IF NOT EXISTS announcement_dismissals_user_idx
  ON public.announcement_dismissals (user_id);
ALTER TABLE public.announcement_dismissals ENABLE ROW LEVEL SECURITY;
-- No policies: service role only.

-- ── 3. Audit trail ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.announcement_audit (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- No FK: the trail outlives a deleted announcement.
  announcement_id uuid NOT NULL,
  partner_id      uuid,
  actor_user_id   uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_role      text,
  action          text NOT NULL CHECK (action IN ('created','updated','scheduled','published','ended','withdrawn','removed_by_admin')),
  -- Title, body and audience as they were after the action.
  snapshot        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS announcement_audit_idx
  ON public.announcement_audit (announcement_id, created_at);
CREATE INDEX IF NOT EXISTS announcement_audit_partner_idx
  ON public.announcement_audit (partner_id, created_at DESC) WHERE partner_id IS NOT NULL;
ALTER TABLE public.announcement_audit ENABLE ROW LEVEL SECURITY;
-- No policies: service role only.

-- ── 4. Known devices (AC25) ─────────────────────────────────
-- device_hash = sha256 hex of "<browser family>|<OS family>|<country>".
-- No raw user agent, IP or city is stored (section 7.6).
CREATE TABLE IF NOT EXISTS public.user_known_devices (
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  device_hash  text NOT NULL,
  first_seen   timestamptz NOT NULL DEFAULT now(),
  last_seen    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, device_hash)
);
ALTER TABLE public.user_known_devices ENABLE ROW LEVEL SECURITY;
-- No policies: service role only.

-- ── 5. System banner dismissals (section 11.6) ──────────────
-- banner_key names what the banner is about, e.g.
-- "partner_access_ended:<candidate_entitlements.id>". No FK, as the keys
-- point at different tables. The banner is only shown for 14 days after
-- the event, so old rows are purged.
CREATE TABLE IF NOT EXISTS public.system_banner_dismissals (
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  banner_key   text NOT NULL CHECK (char_length(banner_key) BETWEEN 1 AND 200),
  dismissed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, banner_key)
);
ALTER TABLE public.system_banner_dismissals ENABLE ROW LEVEL SECURITY;
-- No policies: service role only.

-- ── 6. Retention (section 13.2) ─────────────────────────────
-- Replaces the 002 version: same three purges, plus known devices unseen for
-- 13 months (useless for the 90-day rule) and announcements that ended or
-- were withdrawn over 13 months ago (their dismissals cascade). The audit
-- trail is kept.
CREATE OR REPLACE FUNCTION public.notifications_purge_expired()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  n_notifications int;
  n_deliveries int;
  n_events int;
  n_devices int;
  n_announcements int;
  n_banner_dismissals int;
BEGIN
  DELETE FROM public.notifications WHERE expires_at IS NOT NULL AND expires_at < now();
  GET DIAGNOSTICS n_notifications = ROW_COUNT;

  DELETE FROM public.notification_deliveries WHERE created_at < now() - interval '12 months';
  GET DIAGNOSTICS n_deliveries = ROW_COUNT;

  DELETE FROM public.notification_events e
   WHERE e.occurred_at < now() - interval '13 months'
     AND NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.event_id = e.id)
     AND NOT EXISTS (SELECT 1 FROM public.notification_deliveries d WHERE d.event_id = e.id);
  GET DIAGNOSTICS n_events = ROW_COUNT;

  DELETE FROM public.user_known_devices WHERE last_seen < now() - interval '13 months';
  GET DIAGNOSTICS n_devices = ROW_COUNT;

  DELETE FROM public.announcements
   WHERE status IN ('ended','withdrawn')
     AND coalesce(withdrawn_at, ends_at, updated_at) < now() - interval '13 months';
  GET DIAGNOSTICS n_announcements = ROW_COUNT;

  DELETE FROM public.system_banner_dismissals WHERE dismissed_at < now() - interval '3 months';
  GET DIAGNOSTICS n_banner_dismissals = ROW_COUNT;

  RETURN jsonb_build_object('notifications', n_notifications, 'deliveries', n_deliveries, 'events', n_events,
                            'devices', n_devices, 'announcements', n_announcements,
                            'banner_dismissals', n_banner_dismissals);
END $$;
REVOKE ALL ON FUNCTION public.notifications_purge_expired() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notifications_purge_expired() TO service_role;

COMMIT;
