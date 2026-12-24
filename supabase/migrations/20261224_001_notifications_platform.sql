-- ============================================================
-- Migration: 20261224_001_notifications_platform.sql
-- Spec 23 (Notifications Platform), Slice 1: foundation tables.
-- ============================================================
-- Creates the outbox, in-app inbox, delivery log, preferences, partner
-- notification settings and email suppressions, plus profiles.timezone.
-- Push subscriptions (Slice 5), announcements and known devices (Slice 4)
-- are NOT created here; they ship with their own slices.
--
-- Verified against production on 24 December 2026 (PostgREST OpenAPI):
--   - public.notifications ALREADY EXISTS as an unused legacy table
--     (id, user_id, type, message, link, is_read, created_at), 0 rows, not
--     referenced anywhere in the codebase. It is renamed to a backup below
--     (only if it still has that legacy shape), then the Spec 23 table is
--     created under the same name.
--   - public.profiles exists (id = auth.users.id), no timezone column yet.
--   - public.partners exists.
--
-- Run in Supabase Dashboard -> SQL Editor. Idempotent where practical:
-- safe to re-run. The pg_cron schedule at the bottom is commented out and
-- needs the dispatch secret stored in Vault first (see the note there).
-- ============================================================

BEGIN;

-- ── 0. Legacy notifications table -> backup ─────────────────
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'notifications' AND column_name = 'is_read'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'notifications_legacy_backup_20261224'
  ) THEN
    ALTER TABLE public.notifications RENAME TO notifications_legacy_backup_20261224;
  END IF;
END $$;

-- ── 1. Events (outbox) ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.notification_events (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key      text NOT NULL,
  partner_id     uuid REFERENCES public.partners(id) ON DELETE SET NULL,
  actor_user_id  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  subject_type   text,
  subject_id     text,
  payload        jsonb NOT NULL DEFAULT '{}'::jsonb,
  dedupe_key     text NOT NULL UNIQUE,
  occurred_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notification_events_key_idx
  ON public.notification_events (event_key, occurred_at DESC);
ALTER TABLE public.notification_events ENABLE ROW LEVEL SECURITY;
-- No policies: service role only.

-- ── 2. In-app inbox ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.notifications (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id           uuid NOT NULL REFERENCES public.notification_events(id) ON DELETE CASCADE,
  recipient_user_id  uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  partner_id         uuid REFERENCES public.partners(id) ON DELETE SET NULL,
  event_key          text NOT NULL,
  category           text NOT NULL,
  title              text NOT NULL,
  body               text,
  action_url         text,
  severity           text NOT NULL DEFAULT 'info' CHECK (severity IN ('info','warning','critical')),
  collapse_key       text,
  collapse_count     int  NOT NULL DEFAULT 1,
  read_at            timestamptz,
  archived_at        timestamptz,
  expires_at         timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_inbox_idx
  ON public.notifications (recipient_user_id, created_at DESC)
  WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS notifications_unread_idx
  ON public.notifications (recipient_user_id, created_at DESC)
  WHERE read_at IS NULL AND archived_at IS NULL;
CREATE INDEX IF NOT EXISTS notifications_collapse_idx
  ON public.notifications (recipient_user_id, collapse_key, updated_at DESC)
  WHERE collapse_key IS NOT NULL AND read_at IS NULL;

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS notifications_own_select ON public.notifications;
CREATE POLICY notifications_own_select ON public.notifications
  FOR SELECT TO authenticated USING (recipient_user_id = auth.uid());
DROP POLICY IF EXISTS notifications_own_update ON public.notifications;
CREATE POLICY notifications_own_update ON public.notifications
  FOR UPDATE TO authenticated
  USING (recipient_user_id = auth.uid())
  WITH CHECK (recipient_user_id = auth.uid());

-- A signed-in user may change only read_at and archived_at on their own
-- rows. The service role (server code) is not restricted.
CREATE OR REPLACE FUNCTION public.notifications_guard_user_update()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.event_id IS DISTINCT FROM OLD.event_id
       OR NEW.recipient_user_id IS DISTINCT FROM OLD.recipient_user_id
       OR NEW.partner_id IS DISTINCT FROM OLD.partner_id
       OR NEW.event_key IS DISTINCT FROM OLD.event_key
       OR NEW.category IS DISTINCT FROM OLD.category
       OR NEW.title IS DISTINCT FROM OLD.title
       OR NEW.body IS DISTINCT FROM OLD.body
       OR NEW.action_url IS DISTINCT FROM OLD.action_url
       OR NEW.severity IS DISTINCT FROM OLD.severity
       OR NEW.collapse_key IS DISTINCT FROM OLD.collapse_key
       OR NEW.collapse_count IS DISTINCT FROM OLD.collapse_count
       OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'only read_at and archived_at can be changed';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS notifications_guard_user_update ON public.notifications;
CREATE TRIGGER notifications_guard_user_update
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.notifications_guard_user_update();

-- Live unread counts (Spec 23 section 10.2). RLS applies to Realtime.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END $$;

-- ── 3. Deliveries (email; push joins in Slice 5) ────────────
CREATE TABLE IF NOT EXISTS public.notification_deliveries (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id             uuid NOT NULL REFERENCES public.notification_events(id) ON DELETE CASCADE,
  notification_id      uuid REFERENCES public.notifications(id) ON DELETE SET NULL,
  recipient_user_id    uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  recipient_email      text,
  partner_id           uuid REFERENCES public.partners(id) ON DELETE SET NULL,
  channel              text NOT NULL CHECK (channel IN ('email','push')),
  event_key            text NOT NULL,
  category             text NOT NULL,
  mandatory            boolean NOT NULL DEFAULT false,
  template_key         text NOT NULL,
  render_params        jsonb NOT NULL DEFAULT '{}'::jsonb,
  retryable            boolean NOT NULL DEFAULT true,
  status               text NOT NULL DEFAULT 'queued' CHECK (status IN
    ('queued','scheduled','sending','sent','delivered','delayed','bounced','complained','failed','suppressed','skipped')),
  scheduled_for        timestamptz NOT NULL DEFAULT now(),
  attempt_count        int NOT NULL DEFAULT 0,
  next_attempt_at      timestamptz,
  provider_message_id  text,
  sender_domain        text,
  last_error           text,
  digest_key           text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CHECK (recipient_user_id IS NOT NULL OR recipient_email IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS deliveries_due_idx
  ON public.notification_deliveries ((coalesce(next_attempt_at, scheduled_for)))
  WHERE status IN ('queued','scheduled');
CREATE INDEX IF NOT EXISTS deliveries_stuck_idx
  ON public.notification_deliveries (updated_at)
  WHERE status = 'sending';
CREATE INDEX IF NOT EXISTS deliveries_provider_idx
  ON public.notification_deliveries (provider_message_id)
  WHERE provider_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS deliveries_recipient_idx
  ON public.notification_deliveries (recipient_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS deliveries_created_idx
  ON public.notification_deliveries (created_at DESC);
ALTER TABLE public.notification_deliveries ENABLE ROW LEVEL SECURITY;
-- No policies: service role only.

CREATE OR REPLACE FUNCTION public.notification_deliveries_touch()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS notification_deliveries_touch ON public.notification_deliveries;
CREATE TRIGGER notification_deliveries_touch
  BEFORE UPDATE ON public.notification_deliveries
  FOR EACH ROW EXECUTE FUNCTION public.notification_deliveries_touch();

-- Claim due deliveries for sending (Spec 23 section 5.4). FOR UPDATE SKIP
-- LOCKED means an inline after() dispatch and the cron sweep never claim the
-- same row. Rows stuck in 'sending' for 10 minutes (a crashed function) are
-- reclaimed; the Resend idempotency key stops a double send.
-- p_ids NULL = sweep (oldest due first); p_ids set = only those rows.
CREATE OR REPLACE FUNCTION public.claim_notification_deliveries(p_limit int DEFAULT 50, p_ids uuid[] DEFAULT NULL)
RETURNS SETOF public.notification_deliveries
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT d.id
    FROM public.notification_deliveries d
    WHERE (p_ids IS NULL OR d.id = ANY (p_ids))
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

-- ── 4. Preferences ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category    text NOT NULL,
  channel     text NOT NULL CHECK (channel IN ('in_app','email','push')),
  enabled     boolean NOT NULL,
  digest      text NOT NULL DEFAULT 'immediate' CHECK (digest IN ('immediate','daily','weekly','off')),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, category, channel)
);
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
-- Users read their own rows. Writes go through /api/notifications/preferences
-- (service role), which enforces the mandatory-category rules (AC13).
DROP POLICY IF EXISTS notification_preferences_own_select ON public.notification_preferences;
CREATE POLICY notification_preferences_own_select ON public.notification_preferences
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- ── 5. Partner notification settings ────────────────────────
CREATE TABLE IF NOT EXISTS public.partner_notification_settings (
  partner_id             uuid PRIMARY KEY REFERENCES public.partners(id) ON DELETE CASCADE,
  disabled_categories    text[] NOT NULL DEFAULT '{}',
  reminder_preset        text NOT NULL DEFAULT 'standard' CHECK (reminder_preset IN ('standard','light','off')),
  allocation_thresholds  int[] NOT NULL DEFAULT '{20,10}',
  ops_recipient_user_ids uuid[] NOT NULL DEFAULT '{}',
  updated_at             timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.partner_notification_settings ENABLE ROW LEVEL SECURITY;
-- No policies: service role only.

-- ── 6. Email suppressions (shared with Spec 21) ─────────────
CREATE TABLE IF NOT EXISTS public.email_suppressions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_hash        text NOT NULL,        -- sha256 hex of lower(trim(email))
  scope             text NOT NULL CHECK (scope IN ('global','category','requester')),
  category          text,
  requester_user_id uuid,
  reason            text NOT NULL CHECK (reason IN ('hard_bounce','complaint','unsubscribe','manual','account_deleted')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  lifted_at         timestamptz,
  lifted_by         uuid,
  lifted_reason     text
);
CREATE UNIQUE INDEX IF NOT EXISTS email_suppressions_active_uniq
  ON public.email_suppressions (email_hash, scope, reason, coalesce(category, ''), coalesce(requester_user_id::text, ''))
  WHERE lifted_at IS NULL;
CREATE INDEX IF NOT EXISTS email_suppressions_hash_idx
  ON public.email_suppressions (email_hash) WHERE lifted_at IS NULL;
ALTER TABLE public.email_suppressions ENABLE ROW LEVEL SECURITY;
-- No policies: service role only.

-- ── 7. Timezone for quiet hours and digests ─────────────────
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS timezone text;  -- IANA, e.g. 'Europe/London'

COMMIT;

-- ============================================================
-- Scheduler (run separately, after enabling pg_cron and pg_net under
-- Database -> Extensions, and after the app is deployed with
-- NOTIFICATIONS_DISPATCH_SECRET set).
--
-- 1. Store the same secret in Vault:
--      select vault.create_secret('<NOTIFICATIONS_DISPATCH_SECRET value>', 'notifications_dispatch_secret');
-- 2. Schedule the sweep every minute. The route checks an HMAC-SHA256 of
--    "<timestamp>.<body>" in x-dispatch-signature, within 5 minutes of
--    x-dispatch-timestamp.
--
-- create extension if not exists pgcrypto;
-- select cron.schedule('notifications-dispatch', '* * * * *', $cron$
--   with s as (
--     select decrypted_secret as secret
--     from vault.decrypted_secrets where name = 'notifications_dispatch_secret'
--   ), t as (
--     select extract(epoch from now())::bigint::text as ts
--   )
--   select net.http_post(
--     url     := 'https://app.evidentize.io/api/internal/notifications/dispatch',
--     headers := jsonb_build_object(
--       'content-type', 'application/json',
--       'x-dispatch-timestamp', t.ts,
--       'x-dispatch-signature', encode(extensions.hmac(t.ts || '.{}', s.secret, 'sha256'), 'hex')
--     ),
--     body    := '{}'::jsonb,
--     timeout_milliseconds := 55000
--   )
--   from s, t;
-- $cron$);
--
-- To stop it: select cron.unschedule('notifications-dispatch');
-- ============================================================
