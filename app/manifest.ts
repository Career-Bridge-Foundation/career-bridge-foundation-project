import type { MetadataRoute } from 'next';
import { DESCRIPTION, getBrandIdentity } from '@/lib/partners/metadata';

/**
 * Web app manifest, partner-aware: installing the app from a partner
 * subdomain names it after the partner and uses their primary colour.
 * Icons stay generic; the per-partner tab icon comes from app/icon.tsx.
 */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const brand = await getBrandIdentity();
  return {
    name: brand.name,
    short_name: brand.name,
    description: DESCRIPTION,
    start_url: '/',
    display: 'standalone',
    background_color: '#fafaf9',
    theme_color: brand.primaryColor ?? '#18284e',
    icons: [
      { src: '/favicon.png', sizes: 'any', type: 'image/png' },
      { src: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  };
}
