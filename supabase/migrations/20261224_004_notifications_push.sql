-- ============================================================
-- Spec 23 Slice 5: web push.
--
-- Run AFTER 20261224_001, _002 and _003, in the Supabase Dashboard SQL
-- Editor. Proposal: check against live information_schema before running.
-- Idempotent: safe to run twice.
--
-- 1. push_subscriptions: one row per browser or device (section 12.5).
--    A 404 or 410 from the push service marks it revoked (AC27). Deleting
--    the account cascades (AC29).
-- 2. notifications_purge_expired() also prunes devices not seen for 90
--    days and revoked ones after 30 days (section 12.5).
-- notification_deliveries already allows channel 'push' (001).
-- ============================================================

BEGIN;

-- ── 1. Push subscriptions ───────────────────────────────────
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  -- The push service URL for this browser. Unique: a browser that signs in
  -- as someone else moves to that user.
  endpoint         text NOT NULL UNIQUE CHECK (char_length(endpoint) BETWEEN 10 AND 1000 AND endpoint LIKE 'https://%'),
  p256dh           text NOT NULL CHECK (char_length(p256dh) BETWEEN 20 AND 200),
  auth             text NOT NULL CHECK (char_length(auth) BETWEEN 10 AND 100),
  -- "Chrome on Windows": shown in the preference centre. No raw user agent.
  device_label     text CHECK (device_label IS NULL OR char_length(device_label) <= 80),
  created_at       timestamptz NOT NULL DEFAULT now(),
  -- Bumped when the browser confirms it is still subscribed (page loads).
  last_seen_at     timestamptz NOT NULL DEFAULT now(),
  last_success_at  timestamptz,
  failure_count    int NOT NULL DEFAULT 0,
  revoked_at       timestamptz,
  revoked_reason   text CHECK (revoked_reason IS NULL OR revoked_reason IN ('gone','unsubscribed','signed_out','failing','admin'))
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx
  ON public.push_subscriptions (user_id) WHERE revoked_at IS NULL;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
-- Section 13.5.3: people can see and remove their own devices. Writes go
-- through /api/notifications/push (service role).
DROP POLICY IF EXISTS push_subscriptions_own_select ON public.push_subscriptions;
CREATE POLICY push_subscriptions_own_select ON public.push_subscriptions
  FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS push_subscriptions_own_delete ON public.push_subscriptions;
CREATE POLICY push_subscriptions_own_delete ON public.push_subscriptions
  FOR DELETE TO authenticated USING (user_id = auth.uid());

-- ── 2. Retention ────────────────────────────────────────────
-- Replaces the 003 version: everything it purged, plus push devices.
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
  n_push int;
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

  -- 12.5: unused for 90 days, or revoked over 30 days ago.
  DELETE FROM public.push_subscriptions
   WHERE (revoked_at IS NULL AND last_seen_at < now() - interval '90 days')
      OR (revoked_at IS NOT NULL AND revoked_at < now() - interval '30 days');
  GET DIAGNOSTICS n_push = ROW_COUNT;

  RETURN jsonb_build_object('notifications', n_notifications, 'deliveries', n_deliveries, 'events', n_events,
                            'devices', n_devices, 'announcements', n_announcements,
                            'banner_dismissals', n_banner_dismissals, 'push_subscriptions', n_push);
END $$;
REVOKE ALL ON FUNCTION public.notifications_purge_expired() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notifications_purge_expired() TO service_role;

COMMIT;
