import { NextRequest, NextResponse } from 'next/server';
import { sendEmail } from '@/lib/email/send';
import { REGISTRY, type EventKey } from '@/lib/notifications/registry';
import { resolveBrand } from '@/lib/notifications/brand';
import { renderEmailLayout } from '@/lib/notifications/templates/layout';

// Dev-only email preview (Spec 23 section 9.1.5). Renders any registry event
// with fixture data, through the same layout notify() uses.
//
//   GET /api/dev/email-test                         list events
//   GET /api/dev/email-test?event=legal.terms_accepted[&partnerId=…]
//        -> the rendered HTML (add &format=text for the plain text part)
//   GET /api/dev/email-test?event=…&to=you@example.com
//        -> sends it (straight to Resend, not via the outbox)
//   GET /api/dev/email-test?to=you@example.com      plumbing test, as before

const FIXTURES: Partial<Record<EventKey, Record<string, unknown>>> = {
  'account.invited': { inviteUrl: 'https://app.evidentize.io/redeem?token=example', expiresInDays: 7 },
  'partner.invited': { inviteUrl: 'https://app.evidentize.io/accept-invite?token=example', expiresInDays: 7, roleLabel: 'Partner Admin' },
  'mentoring.added': { consoleUrl: '/mentor' },
  'legal.terms_accepted': { documentType: 'partner_programme_terms', version: '2.1', acceptedAt: new Date().toISOString() },
  'legal.terms_version_published': { documentType: 'partner_programme_terms', version: '2.1' },
  'ops.delivery_failures': { windowLabel: 'last hour', failed: 6, attempted: 80, ratePct: 7.5, mandatoryFailed: 1, trigger: 'rate' },
  'ops.bounce_complaint_rate': { sent: 400, bounced: 22, complained: 1, bounceRatePct: 5.5, complaintRatePct: 0.25 },
  // Slice 2
  'account.welcome': { firstName: 'Ada' },
  'payments.credits_added': { credits: 3, source: 'sponsor_code' },
  'payments.purchase_completed': { packLabel: 'Starter pack', credits: 3, amount: '£12.00' },
  'payments.purchase_failed': { packLabel: 'Starter pack', credits: 3 },
  'access.discipline_removed': { disciplines: ['Cyber Security'], hadInProgress: true },
  'evaluation.completed': { simulationTitle: 'Vitara Health Product Launch', resultsPath: '/simulate/vitara-health/results?session_id=00000000-0000-0000-0000-000000000000' },
  'evaluation.failed': { simulationTitle: 'Vitara Health Product Launch', simulationPath: '/simulate/vitara-health' },
  'credential.issued': { simulationTitle: 'Vitara Health Product Launch', credentialUrl: 'https://credsverse.com/credentials/example', resultsPath: '/simulate/vitara-health/results' },
  'credential.replaced': { simulationTitle: 'Vitara Health Product Launch', credentialUrl: 'https://credsverse.com/credentials/example-2', resultsPath: '/simulate/vitara-health/results' },
  'credential.revoked': { simulationTitle: 'Vitara Health Product Launch', resultsPath: '/simulate/vitara-health/results', reason: 'retake' },
  'debrief.ready': { simulationTitle: 'Vitara Health Product Launch', resultsPath: '/simulate/vitara-health/results' },
  'access.removed_from_team': { roleLabel: 'Mentor' },
  'partner.discipline_changed': { added: ['Business Analysis'], removed: ['Cyber Security'], affectedCandidates: 4 },
};
const AUTH_TRANSIENT = { confirmationUrl: 'https://app.evidentize.io/auth/callback?token_hash=example&type=signup', otpCode: '123456' };

export async function GET(req: NextRequest) {
  if (process.env.NODE_ENV === 'production') {
    return NextResponse.json({ error: 'disabled in production' }, { status: 403 });
  }

  const params = req.nextUrl.searchParams;
  const to = params.get('to');
  const eventKey = params.get('event') as EventKey | null;
  const partnerId = params.get('partnerId');
  const brand = await resolveBrand(partnerId);

  if (!eventKey) {
    if (!to) {
      return NextResponse.json({
        events: Object.values(REGISTRY)
          .filter((d) => d.email)
          .map((d) => ({ key: d.key, category: d.category, description: d.description })),
      });
    }
    const result = await sendEmail({
      to,
      from: brand.from,
      subject: 'Evidentize email plumbing test',
      html: `<p>Resend is wired. From-domain: <strong>${brand.senderDomain}</strong> (neutral: ${brand.isNeutral}).</p>`,
      text: `Resend is wired. From-domain: ${brand.senderDomain}.`,
    });
    return NextResponse.json({ brand, result });
  }

  const def = REGISTRY[eventKey];
  if (!def?.email) return NextResponse.json({ error: `no email template for ${eventKey}` }, { status: 404 });

  const payload = FIXTURES[eventKey] ?? { actionType: eventKey.replace(/^auth\./, '') };
  const rendered = (def.email as (p: unknown, c: unknown, t?: unknown) => ReturnType<NonNullable<typeof def.email>>)(
    payload,
    { brand },
    eventKey.startsWith('auth.') ? AUTH_TRANSIENT : undefined,
  );
  const email =
    rendered.kind === 'raw'
      ? rendered
      : renderEmailLayout(rendered.content, brand, {
          reason: rendered.reason,
          unsubscribeUrl: `${brand.neutralAppUrl}/unsubscribe?token=preview`,
          manageUrl: `${brand.appUrl}/account/notifications`,
        });

  if (!to) {
    return params.get('format') === 'text'
      ? new NextResponse(email.text, { headers: { 'content-type': 'text/plain; charset=utf-8' } })
      : new NextResponse(email.html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  }

  const result = await sendEmail({
    to,
    from: brand.from,
    subject: `[preview] ${email.subject}`,
    html: email.html,
    text: email.text,
    ...(brand.replyTo ? { replyTo: brand.replyTo } : {}),
  });
  return NextResponse.json({ event: eventKey, result });
}
