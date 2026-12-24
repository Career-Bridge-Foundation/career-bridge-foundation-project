import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { supabaseServer } from '@/lib/supabase/server';
import { sendEmail } from '@/lib/email/send';
import { notify } from '@/lib/notifications';
import { resolveBrand } from '@/lib/notifications/brand';
import { verifyStandardWebhook } from '@/lib/notifications/signatures';
import { authEmail, authEventKey } from '@/lib/notifications/templates/auth';
import { isSecurityNotice, notifySecurityFromHook } from '@/lib/notifications/security';

export const runtime = 'nodejs';

/**
 * Supabase Auth "Send Email" hook — replaces Supabase's own (single,
 * unbranded, project-wide) auth emails with our own partner-branded send for
 * every auth email type: signup confirmation, password recovery, magic
 * link, email change, reauthentication. See lib/email/templates/auth-hook.ts
 * for the rendering, docs/WHITE_LABELING.md for the full design.
 *
 * Authenticated purely by Standard Webhooks HMAC signature (server-to-server
 * call from Supabase, no user session) — verify BEFORE parsing the body.
 * On any failure here Supabase does not fall back to its own email; the auth
 * action still completes but the user gets no email, so this endpoint must
 * be deployed and smoke-tested BEFORE the hook is switched on in the
 * Supabase Dashboard (Authentication -> Hooks -> Send Email hook).
 */
function hookError(httpCode: number, message: string) {
  // Shape Supabase's Auth Hooks expect on failure.
  return NextResponse.json({ error: { http_code: httpCode, message } }, { status: httpCode });
}

type HookPayload = {
  user: {
    id: string;
    email: string;
    user_metadata?: Record<string, unknown>;
  };
  email_data: {
    token?: string;
    token_hash?: string;
    token_new?: string;
    token_hash_new?: string;
    redirect_to?: string;
    site_url?: string;
    email_action_type: string;
    // Security notices (Spec 23 Slice 4): context for *_notification types.
    old_email?: string;
    old_phone?: string;
    provider?: string;
    factor_type?: string;
  };
};

async function resolvePartnerIdForUser(userId: string, metadata: Record<string, unknown>): Promise<string | null> {
  const fromMetadata = typeof metadata.partner_id === 'string' ? metadata.partner_id : null;
  if (fromMetadata) return fromMetadata;

  // Metadata only carries partner_id for accounts created through the
  // branded signup form. Partner/mentor staff accounts (admin.createUser())
  // never get that metadata, so fall back to their role row.
  const { data } = await supabaseServer
    .from('user_roles')
    .select('partner_id')
    .eq('user_id', userId)
    .maybeSingle();
  return (data?.partner_id as string | null) ?? null;
}

/**
 * Build the /auth/callback link for the email. redirect_to is the full
 * callback URL the browser asked for (e.g. https://<partner>.evidentize.io
 * /auth/callback?next=/accept-invite?token=…), so token_hash/type are merged
 * into ITS query string — appending a second /auth/callback path to it used
 * to swallow token_hash into `next`. Keeping redirect_to's origin is what
 * keeps the user on their partner subdomain. site_url is only the fallback
 * (Supabase substitutes it when redirect_to isn't allow-listed).
 */
function buildConfirmationUrl(emailData: HookPayload['email_data']): string | null {
  if (!emailData.token_hash) return null;
  const base =
    emailData.redirect_to ||
    (emailData.site_url ? `${emailData.site_url.replace(/\/+$/, '')}/auth/callback` : '');
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    return null;
  }
  if (url.pathname !== '/auth/callback') url.pathname = '/auth/callback';
  url.searchParams.set('token_hash', emailData.token_hash);
  url.searchParams.set('type', emailData.email_action_type);
  return url.toString();
}

export async function POST(request: Request) {
  const secret = process.env.SUPABASE_AUTH_HOOK_SECRET;
  if (!secret) {
    console.error('[send-email-hook] SUPABASE_AUTH_HOOK_SECRET is not set');
    return hookError(500, 'hook not configured');
  }

  const payload = await request.text();
  const webhookId = request.headers.get('webhook-id');
  const verified = verifyStandardWebhook({
    payload,
    id: webhookId,
    timestamp: request.headers.get('webhook-timestamp'),
    signatureHeader: request.headers.get('webhook-signature'),
    secret,
  });
  if (!verified.ok) {
    const message =
      verified.reason === 'missing_headers' ? 'missing webhook signature headers'
      : verified.reason === 'stale_timestamp' ? 'stale webhook timestamp'
      : 'invalid webhook signature';
    return hookError(401, message);
  }

  let body: HookPayload;
  try {
    body = JSON.parse(payload);
  } catch {
    return hookError(400, 'invalid JSON body');
  }

  const user = body?.user;
  const emailData = body?.email_data;
  if (!user?.email || !emailData?.email_action_type) {
    return hookError(400, 'malformed hook payload');
  }

  // Supabase's own security notices (password, email, identity, phone, MFA
  // changes) carry no link or code. They become security.* events with our
  // Evidentize-sender templates. Always 200: a notice problem must never
  // block the change itself (Supabase's docs don't say whether an error
  // here would).
  if (isSecurityNotice(emailData.email_action_type)) {
    await notifySecurityFromHook({
      actionType: emailData.email_action_type,
      user: { id: user.id, email: user.email },
      emailData,
      hookId: webhookId ?? randomUUID(),
    });
    return NextResponse.json({});
  }

  try {
    const metadata = user.user_metadata ?? {};
    const partnerId = await resolvePartnerIdForUser(user.id, metadata);
    const actionType = emailData.email_action_type;
    const transient = { confirmationUrl: buildConfirmationUrl(emailData), otpCode: emailData.token ?? null };

    // Spec 23: through notify(), sent inline so Supabase gets a real
    // success or failure. Only actionType is stored; the link and code are
    // single-use secrets passed in memory (decision 11), so these deliveries
    // are never retried from the sweep. Every hook call is its own event:
    // Supabase can re-send a hook, and a re-sent hook must re-send the email.
    const result = await notify({
      eventKey: authEventKey(actionType),
      recipients: [{ email: user.email }],
      partnerId,
      actorUserId: user.id,
      subject: { type: 'auth_user', id: user.id },
      payload: { actionType },
      dedupeKey: `auth.${actionType}:${webhookId}:${randomUUID()}`,
      dispatch: 'inline',
      transient,
    });

    const outcome = result.outcomes?.[0];
    if (!outcome) {
      // The outbox itself is unavailable (e.g. a database error). Auth email
      // must not depend on it: send directly, unlogged, and say so.
      console.error('[send-email-hook] notify() unavailable, sending directly', result.error);
      const brand = await resolveBrand(partnerId);
      const rendered = authEmail({ actionType }, { brand }, transient);
      if (rendered.kind !== 'raw') return hookError(500, 'unexpected template');
      const direct = await sendEmail({
        to: user.email,
        from: brand.from,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        ...(brand.replyTo ? { replyTo: brand.replyTo } : {}),
      });
      if (!direct.ok) {
        console.error('[send-email-hook] direct send failed', actionType, direct.error);
        return hookError(500, 'email send failed');
      }
      return NextResponse.json({});
    }

    if (outcome.status !== 'sent') {
      console.error('[send-email-hook] send failed', actionType, outcome.status, outcome.error);
      return hookError(500, 'email send failed');
    }

    return NextResponse.json({});
  } catch (err) {
    console.error('[send-email-hook] unexpected error', err);
    return hookError(500, 'internal error');
  }
}
