import { ImageResponse } from 'next/og';
import { loadGoogleFont } from '@/lib/og/loadGoogleFont';
import { NAVY } from '@/constants/colors';
import { TAGLINE, getBrandIdentity } from '@/lib/partners/metadata';

// Generic alt: this export is static, while the image itself is per-brand.
export const alt = 'Practice into proof. Proof into portfolio.';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

/**
 * Site share image, partner-aware: on a partner subdomain it shows the
 * partner's name on their primary colour. The root layout points og:image at
 * the request's own host on partner subdomains, so crawlers fetch this route
 * with the partner headers set.
 */
export default async function OgImage() {
  const brand = await getBrandIdentity();
  const base = brand.primaryColor ?? NAVY;
  const [fraunces, inter] = await Promise.all([
    loadGoogleFont('Fraunces', 700),
    loadGoogleFont('Inter', 400),
  ]);

  const fonts: {
    name: string;
    data: ArrayBuffer;
    weight: 400 | 700;
    style: 'normal';
  }[] = [];
  if (fraunces) fonts.push({ name: 'Fraunces', data: fraunces, weight: 700, style: 'normal' });
  if (inter) fonts.push({ name: 'Inter', data: inter, weight: 400, style: 'normal' });

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          gap: 20,
          padding: '64px 72px',
          background: brand.primaryColor
            ? base
            : `linear-gradient(150deg, #22345c 0%, ${NAVY} 45%, #0d1730 100%)`,
        }}
      >
        <div
          style={{
            display: 'flex',
            fontFamily: fraunces ? 'Fraunces' : 'serif',
            fontSize: 76,
            fontWeight: 700,
            color: '#ffffff',
            lineHeight: 1.1,
            letterSpacing: '-0.01em',
          }}
        >
          {brand.name}
        </div>
        <div
          style={{
            display: 'flex',
            fontFamily: inter ? 'Inter' : 'sans-serif',
            fontSize: 30,
            fontWeight: 400,
            color: 'rgba(255,255,255,0.65)',
            maxWidth: 820,
            lineHeight: 1.4,
          }}
        >
          {TAGLINE}
        </div>
      </div>
    ),
    { ...size, fonts: fonts.length > 0 ? fonts : undefined },
  );
}
