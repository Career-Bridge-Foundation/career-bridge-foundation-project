-- ============================================================
-- Spec 23 Slice 3: scheduler, reminders, digests.
--
-- Run AFTER 20261224_001_notifications_platform.sql, in the Supabase
-- Dashboard SQL Editor. Proposal: check against live information_schema
-- before running. Idempotent: safe to run twice.
--
-- 1. 'digested' delivery status: an email folded into a digest.
-- 2. claim_notification_deliveries() skips rows waiting for a digest
--    (digest_key set); the digest builder takes those.
-- 3. Dispatcher heartbeat, and a stall check that emails the ops address
--    straight through Resend, bypassing the queue (AC20).
-- 4. Retention purge (AC30, section 13.2).
-- 5. Scheduler block (commented): dispatch every minute, reminders and
--    digests hourly, stall check every 5 minutes, purge daily.
-- ============================================================

BEGIN;

-- ── 1. 'digested' status ────────────────────────────────────
DO $$
DECLARE c text;
BEGIN
  SELECT conname INTO c
  FROM pg_constraint
  WHERE conrelid = 'public.notification_deliveries'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) ILIKE '%status%queued%';
  IF c IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.notification_deliveries DROP CONSTRAINT %I', c);
  END IF;
END $$;
ALTER TABLE public.notification_deliveries
  ADD CONSTRAINT notification_deliveries_status_check CHECK (status IN
    ('queued','scheduled','sending','sent','delivered','delayed','bounced','complained',
     'failed','suppressed','skipped','digested'));

-- Emails waiting for a recipient's next digest.
CREATE INDEX IF NOT EXISTS deliveries_digest_idx
  ON public.notification_deliveries (recipient_user_id, digest_key, scheduled_for)
  WHERE status = 'scheduled' AND digest_key IS NOT NULL;

-- ── 2. Claim skips digest rows ──────────────────────────────
CREATE OR REPLACE FUNCTION public.claim_notification_deliveries(p_limit int DEFAULT 50, p_ids uuid[] DEFAULT NULL)
RETURNS SETOF public.notification_deliveries
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT d.id
    FROM public.notification_deliveries d
    WHERE (p_ids IS NULL OR d.id = ANY (p_ids))
      AND d.digest_key IS NULL
      AND (
        (d.status IN ('queued','scheduled') AND coalesce(d.next_attempt_at, d.scheduled_for) <= now())
        OR (d.status = 'sending' AND d.updated_at < now() - interval '10 minutes')
      )
    ORDER BY coalesce(d.next_attempt_at, d.scheduled_for)
    LIMIT greatest(1, least(p_limit, 200))
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.notification_deliveries d
     SET status = 'sending',
         attempt_count = d.attempt_count + 1
    FROM due
   WHERE d.id = due.id
  RETURNING d.*;
END $$;
REVOKE ALL ON FUNCTION public.claim_notification_deliveries(int, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_deliveries(int, uuid[]) TO service_role;

-- ── 3. Heartbeat and stall alert ────────────────────────────
-- One row. The dispatch route stamps last_success_at after each sweep.
CREATE TABLE IF NOT EXISTS public.notification_dispatch_heartbeat (
  id               smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  last_success_at  timestamptz,
  last_alert_at    timestamptz,
  updated_at       timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.notification_dispatch_heartbeat (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.notification_dispatch_heartbeat ENABLE ROW LEVEL SECURITY;
-- No policies: service role only.

-- ops.dispatcher_stalled (section 7.4): if no sweep has succeeded for 10
-- minutes, email the ops address straight through the Resend API from the
-- database, because the app's own sending path is what has stalled. At most
-- one alert an hour. Reads two Vault secrets (see the scheduler block):
-- resend_api_key and ops_alert_email. Does nothing until a first sweep has
-- succeeded, so a fresh install doesn't alert.
CREATE OR REPLACE FUNCTION public.notifications_check_dispatcher_stall()
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  hb public.notification_dispatch_heartbeat;
  api_key text;
  ops_to text;
BEGIN
  SELECT * INTO hb FROM public.notification_dispatch_heartbeat WHERE id = 1;
  IF hb.last_success_at IS NULL THEN RETURN 'no sweep yet'; END IF;
  IF hb.last_success_at > now() - interval '10 minutes' THEN RETURN 'ok'; END IF;
  IF hb.last_alert_at IS NOT NULL AND hb.last_alert_at > now() - interval '60 minutes' THEN
    RETURN 'stalled, alert already sent';
  END IF;

  SELECT decrypted_secret INTO api_key FROM vault.decrypted_secrets WHERE name = 'resend_api_key';
  SELECT decrypted_secret INTO ops_to FROM vault.decrypted_secrets WHERE name = 'ops_alert_email';
  IF api_key IS NULL OR ops_to IS NULL THEN RETURN 'stalled, but resend_api_key or ops_alert_email is not in Vault'; END IF;

  PERFORM net.http_post(
    url     := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Authorization', 'Bearer ' || api_key, 'Content-Type', 'application/json'),
    body    := jsonb_build_object(
      'from', 'Evidentize Alerts <noreply@email.evidentize.io>',
      'to', jsonb_build_array(ops_to),
      'subject', 'Notifications dispatcher has stalled',
      'text', 'No notification sweep has succeeded since '
              || to_char(hb.last_success_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC. '
              || 'Emails are queuing but not being sent. Check the notifications-dispatch cron job '
              || '(cron.job_run_details) and the /api/internal/notifications/dispatch route on Vercel.'
    )
  );
  UPDATE public.notification_dispatch_heartbeat SET last_alert_at = now(), updated_at = now() WHERE id = 1;
  RETURN 'stalled, alert sent';
END $$;
REVOKE ALL ON FUNCTION public.notifications_check_dispatcher_stall() FROM PUBLIC, anon, authenticated;

-- ── 4. Retention purge (AC30) ───────────────────────────────
-- Inbox items past expires_at (180 days, or 13 months for security and
-- legal), delivery rows older than 12 months, and events left with nothing
-- pointing at them after 13 months. Suppressions are never purged.
CREATE OR REPLACE FUNCTION public.notifications_purge_expired()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  n_notifications int;
  n_deliveries int;
  n_events int;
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

  RETURN jsonb_build_object('notifications', n_notifications, 'deliveries', n_deliveries, 'events', n_events);
END $$;
REVOKE ALL ON FUNCTION public.notifications_purge_expired() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notifications_purge_expired() TO service_role;

COMMIT;

-- ============================================================
-- Scheduler (run separately, after enabling pg_cron and pg_net under
-- Database -> Extensions, and after the app is deployed with
-- NOTIFICATIONS_DISPATCH_SECRET set). Replaces the commented block at the
-- end of 20261224_001: if you already scheduled 'notifications-dispatch'
-- from there, leave it; cron.schedule with the same name updates it.
--
-- Vault secrets (once):
--   select vault.create_secret('<NOTIFICATIONS_DISPATCH_SECRET value>', 'notifications_dispatch_secret');
--   select vault.create_secret('<RESEND_API_KEY value>', 'resend_api_key');
--   select vault.create_secret('ops@evidentize.io', 'ops_alert_email');
--
-- A helper so each job is one line. Signs "<timestamp>.{}" with the shared
-- secret; the routes check it within 5 minutes.
--
-- create extension if not exists pgcrypto;
-- create or replace function public.notifications_call(path text)
-- returns bigint language sql security definer set search_path = public as $fn$
--   select net.http_post(
--     url     := 'https://app.evidentize.io' || path,
--     headers := jsonb_build_object(
--       'content-type', 'application/json',
--       'x-dispatch-timestamp', t.ts,
--       'x-dispatch-signature', encode(extensions.hmac(t.ts || '.{}', s.secret, 'sha256'), 'hex')
--     ),
--     body    := '{}'::jsonb,
--     timeout_milliseconds := 55000
--   )
--   from (select decrypted_secret as secret from vault.decrypted_secrets
--         where name = 'notifications_dispatch_secret') s,
--        (select extract(epoch from now())::bigint::text as ts) t;
-- $fn$;
-- revoke all on function public.notifications_call(text) from public, anon, authenticated;
--
-- select cron.schedule('notifications-dispatch',  '* * * * *',  $$select public.notifications_call('/api/internal/notifications/dispatch')$$);
-- select cron.schedule('notifications-reminders', '5 * * * *',  $$select public.notifications_call('/api/internal/notifications/reminders')$$);
-- -- Hourly: each run sends digests to recipients for whom it is now 08:00 local.
-- select cron.schedule('notifications-digests',   '0 * * * *',  $$select public.notifications_call('/api/internal/notifications/digests')$$);
-- select cron.schedule('notifications-stall',     '*/5 * * * *', $$select public.notifications_check_dispatcher_stall()$$);
-- select cron.schedule('notifications-purge',     '30 3 * * *', $$select public.notifications_purge_expired()$$);
--
-- Check runs: select * from cron.job_run_details order by start_time desc limit 20;
-- Stop one:   select cron.unschedule('notifications-reminders');
-- ============================================================
