-- Partner subdomain auth & routing
--
-- 1. partners.social_links: the partner's own social profiles, edited on
--    /partner/branding and shown in the footer of their branded subdomain.
--    Shape: { "linkedin": "https://…", "facebook": "https://…", … }; keys are
--    validated in app code (lib/partners/socialLinks.ts), not here.
--
-- 2. partner_public_branding gains social_links. Presentation-only and already
--    anon-readable, same as the logo/colour columns.
--    The view is dropped and recreated (see below), so the live column order
--    doesn't matter. The app reads it with select=*, by column name.
--
-- 3. my_partner_access(): the approved partners the signed-in user belongs to.
--    middleware.ts calls it on every partner-subdomain request to stop users
--    who were never invited by that partner, and /not-invited uses it to
--    list the partners they CAN use. SECURITY DEFINER because a talent cannot
--    read partners or another role's rows through RLS; it only ever answers
--    for auth.uid().
--
--    Membership:
--      partner / mentor  → user_roles.partner_id
--      talent            → an unrevoked candidate_entitlements grant, or
--                          portfolio_profiles.provisioned_by_partner
--    portfolio_profiles.user_id is the live link column (see
--    lib/partners/candidateProgress.ts, verified against production).

ALTER TABLE partners
  ADD COLUMN IF NOT EXISTS social_links JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Drop and recreate rather than CREATE OR REPLACE: REPLACE fails (42P16) if
-- the live column order differs from this list, and the migration files and
-- production have already disagreed on that order. Wrapped in a transaction
-- so anon is never left without the view. DROP has no CASCADE on purpose:
-- if anything depends on this view, it fails safely instead of dropping it.
BEGIN;

DROP VIEW IF EXISTS partner_public_branding;

CREATE VIEW partner_public_branding AS
SELECT
  id,
  subdomain,
  name,
  logo_url_on_light,
  logo_url_on_dark,
  logo_url_icon,
  primary_color,
  secondary_color,
  social_links
FROM partners
-- Same filter as PRODUCTION (pg_get_viewdef, 2026-12-24): approved only, no
-- subdomain filter. The app always queries it with subdomain=eq.<label>.
WHERE status = 'approved';

GRANT SELECT ON partner_public_branding TO anon;

COMMIT;

CREATE OR REPLACE FUNCTION my_partner_access()
RETURNS TABLE (
  partner_id        uuid,
  name              text,
  subdomain         text,
  logo_url_on_light text,
  via               text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH links AS (
    SELECT ur.partner_id AS pid, ur.role::text AS via
      FROM user_roles ur
     WHERE ur.user_id = uid
       AND ur.role::text IN ('partner', 'mentor')
       AND ur.partner_id IS NOT NULL
    UNION
    SELECT ce.granted_by_partner, 'talent'
      FROM candidate_entitlements ce
      JOIN portfolio_profiles pp ON pp.id = ce.candidate_id
     WHERE pp.user_id = uid
       AND ce.revoked_at IS NULL
    UNION
    SELECT pp.provisioned_by_partner, 'talent'
      FROM portfolio_profiles pp
     WHERE pp.user_id = uid
       AND pp.provisioned_by_partner IS NOT NULL
  )
  SELECT DISTINCT ON (p.id)
         p.id, p.name::text, p.subdomain::text, p.logo_url_on_light::text, l.via
    FROM links l
    JOIN partners p ON p.id = l.pid
   WHERE p.status = 'approved'
   ORDER BY p.id, l.via;
END;
$$;

REVOKE ALL ON FUNCTION my_partner_access() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION my_partner_access() TO authenticated;
