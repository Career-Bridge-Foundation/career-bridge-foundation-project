import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { getPortfolioBySlug } from '@/lib/portfolio/getPortfolioBySlug';
import { PLATFORM_NAME } from '@/lib/partners/metadata';
import { createClient } from '@/lib/supabase/server';
import { getCandidateHomeSubdomain } from '@/lib/partners/candidateHomeSubdomain';
import { isPartnerSubdomainLabel, partnerOrigin, resolvePartnerBranding } from '@/lib/partners/branding';
import { Header } from '@/components/layout/Header';
import { EditPortfolioButton } from './EditPortfolioButton';
import { ShareButton } from './ShareButton';
import { TemplateRenderer } from './templates/TemplateRenderer';

const TEAL = '#4DC5D2';

// ── Metadata ──────────────────────────────────────────────────────────

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const data = await getPortfolioBySlug(slug);
  if (!data) return { title: 'Portfolio not found' };

  const { candidate, profile } = data;
  // Portfolios always render on the canonical host (middleware redirects
  // /portfolio/* off partner subdomains so they outlive a partner), so they
  // stay platform-branded. `absolute` skips the root "%s | <brand>" template,
  // which would otherwise repeat the brand.
  const portfolioTitle = `${candidate.fullName} — ${PLATFORM_NAME} Portfolio`;
  return {
    title: { absolute: portfolioTitle },
    description:
      profile.headline ??
      `${candidate.fullName}'s verified ${PLATFORM_NAME} portfolio`,
    openGraph: {
      title:       portfolioTitle,
      description: profile.headline ?? `${candidate.fullName}'s verified ${PLATFORM_NAME} portfolio`,
      images:      [`/portfolio/${slug}/opengraph-image`],
    },
    twitter: {
      card:   'summary_large_image',
      title:  portfolioTitle,
      images: [`/portfolio/${slug}/opengraph-image`],
    },
  };
}

// ── Page ──────────────────────────────────────────────────────────────

export default async function PortfolioPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { slug } = await params;
  const data = await getPortfolioBySlug(slug);
  if (!data) notFound();

  // ?from= is the partner subdomain the visitor actually arrived from, set by
  // middleware's canonical-host redirect. It beats the entitlement lookup
  // below (it works for logged-out visitors and candidates with no
  // entitlement yet), but only for a live, approved partner — a stale or
  // hand-edited value can't send anyone to a dead host.
  const fromParam = (await searchParams).from;
  const fromLabel = typeof fromParam === 'string' ? fromParam.toLowerCase() : null;
  const fromSubdomain =
    fromLabel && isPartnerSubdomainLabel(fromLabel) && (await resolvePartnerBranding(fromLabel))
      ? fromLabel
      : null;

  // Ownership detection — done separately so getPortfolioBySlug stays
  // privacy-gated and never exposes user_id in its return type. The query
  // is constrained to the viewer's own row so RLS allows it cleanly.
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  let isOwner = false;
  // Whichever partner subdomain the VIEWER (if logged in) belongs to — not
  // whoever owns this portfolio. A candidate looking at someone else's
  // portfolio should still land back on their OWN partner's subdomain, not
  // the portfolio owner's.
  let homeSubdomain: string | null = fromSubdomain;
  if (user) {
    const { data: ownerRow } = await supabase
      .from('portfolio_profiles')
      .select('user_id')
      .eq('slug', slug)
      .eq('user_id', user.id)
      .limit(1)
      .maybeSingle();
    isOwner = !!ownerRow;
    homeSubdomain ??= await getCandidateHomeSubdomain(user.id);
  }
  // Straight to the dashboard for anyone who has one. A partner subdomain has
  // no public home page: signed-out visitors get its sign-in page either way.
  const backToHomeHref = homeSubdomain
    ? `${partnerOrigin(homeSubdomain, (await headers()).get('host'))}/dashboard`
    : user ? '/dashboard' : '/';

  return (
    <div
      style={{
        minHeight:  '100vh',
        background: `
          radial-gradient(ellipse at 75% 0%, rgba(77,197,210,0.07) 0%, transparent 55%),
          radial-gradient(ellipse at 10% 80%, rgba(0,51,89,0.04) 0%, transparent 50%),
          #FAFAFA
        `,
      }}
    >
      <style>{`
        .portfolio-back-link {
          transition: opacity 0.2s ease;
        }
        .portfolio-back-link:hover {
          opacity: 0.7;
        }
      `}</style>
      {/* Only the owner gets the site navbar. Everyone else sees the portfolio
          on its own, like a CV. */}
      {isOwner && <Header variant="solid" />}
      <main
        className="w-full mx-auto px-6"
        style={{
          maxWidth:      '720px',
          paddingTop:    isOwner ? '112px' : '88px',
          paddingBottom: '120px',
        }}
      >

        {/* ── Back button + Edit button row ──────────────────────── */}
        <div
          style={{
            marginBottom:   '40px',
            display:        'flex',
            alignItems:     'center',
            justifyContent: isOwner ? 'flex-end' : 'space-between',
            gap:            '12px',
            animation:      'portfolio-fade-up 0.5s ease both',
            animationDelay: '0.15s',
          }}
        >
          {!isOwner && <Link
            href={backToHomeHref}
            className="portfolio-back-link"
            style={{
              display:        'inline-flex',
              alignItems:     'center',
              gap:            '8px',
              fontSize:       '11px',
              fontWeight:     600,
              color:          TEAL,
              textDecoration: 'none',
              letterSpacing:  '0.12em',
              textTransform:  'uppercase',
            }}
          >
            <span>←</span>
            {backToHomeHref === '/' ? 'Back to Home' : 'Back to Dashboard'}
          </Link>}

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ShareButton candidateName={data.candidate.fullName} slug={slug} />
            <EditPortfolioButton isOwner={isOwner} />
          </div>
        </div>

        {/* ── Template-driven layout ─────────────────────────────── */}
        <TemplateRenderer data={data} />

      </main>

      {/* ── Footer ─────────────────────────────────────────────────── */}
      <footer
        className="w-full text-center"
        style={{ paddingBottom: '40px' }}
      >
        <Link
          href="/"
          style={{
            fontSize:       '11px',
            color:          '#bbb',
            textDecoration: 'none',
            letterSpacing:  '0.06em',
          }}
        >
          Powered by Evidentize
        </Link>
      </footer>

    </div>
  );
}
