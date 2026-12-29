import { NextRequest, NextResponse } from 'next/server';
import { sendEmail } from '@/lib/email/send';
import { REGISTRY, type EventKey } from '@/lib/notifications/registry';
import { resolveBrand } from '@/lib/notifications/brand';
import { renderPreview } from '@/lib/notifications/preview';

// Dev-only email preview (Spec 23 section 9.1.5). Renders any registry event
// with fixture data, through the same layout notify() uses.
//
//   GET /api/dev/email-test                         list events
//   GET /api/dev/email-test?event=legal.terms_accepted[&partnerId=…]
//        -> the rendered HTML (add &format=text for the plain text part)
//   GET /api/dev/email-test?event=…&to=you@example.com
//        -> sends it (straight to Resend, not via the outbox)
//   GET /api/dev/email-test?to=you@example.com      plumbing test, as before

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

  const email = renderPreview(eventKey, brand);
  if (!email) return NextResponse.json({ error: `no preview data for ${eventKey}: add it to lib/notifications/fixtures.ts` }, { status: 404 });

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
