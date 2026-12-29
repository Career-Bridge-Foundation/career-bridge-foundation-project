"use client";

import type { ReactNode } from "react";
import { useBranding } from "@/components/branding/BrandingProvider";
import type { PartnerBranding } from "@/lib/partners/branding";
import { SOCIAL_PLATFORMS, type SocialPlatform } from "@/lib/partners/socialLinks";

const NAV_LINKS = [
  {
    id: 1,
    name: "Home",
    url: "https://evidentize.io"
  },
  {
    id: 2,
    name: "How It Works",
    url: "/how-it-works"
  },
  {
    id: 3,
    name: "Disciplines",
    url: "/simulations"
  },
  {
    id: 4,
    name: "Contact",
    url: "https://evidentize.io/contact"
  },
]

const POLICY_LINKS = [
  {
    id: 1,
    name: "Privacy Policy",
    url: "https://evidentize.io/privacy-policy"
  },
  {
    id: 2,
    name: "Terms of Use",
    url: "https://evidentize.io/terms-of-use"
  },
  {
    id: 3,
    name: "Safeguarding Policy",
    url: "https://evidentize.io/safeguarding-policy"
  },
  {
    id: 4,
    name: "Data Protection",
    url: "https://evidentize.io/data-protection"
  },
  {
    id: 5,
    name: "Complaints Procedure",
    url: "https://evidentize.io/complaints-procedure"
  },
  {
    id: 6,
    name: "Other Policies",
    url: "https://evidentize.io/policies"
  },
]

const CONTACTS = [
  { label: "General Enquiries", email: "hello@evidentize.io" },
  { label: "Partnership Enquiries", email: "partnerships@evidentize.io" },
];

const SOCIALS: { name: string; url: string; icon: ReactNode }[] = [
  {
    name: "Instagram",
    url: "https://www.instagram.com/evidentize",
    icon: (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="17.5" cy="6.5" r="0.5" fill="currentColor" stroke="none" />
      </svg>
    ),
  },
  {
    name: "LinkedIn",
    url: "https://www.linkedin.com/company/evidentize",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z" />
        <rect x="2" y="9" width="4" height="12" />
        <circle cx="4" cy="4" r="2" />
      </svg>
    ),
  },
  {
    name: "Facebook",
    url: "https://www.facebook.com/evidentize",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
      </svg>
    ),
  },
];

// Icons for partner-supplied socials (Instagram / LinkedIn / Facebook reuse
// the Evidentize icons above, so both footers look the same).
const SOCIAL_ICONS: Record<SocialPlatform, ReactNode> = {
  instagram: SOCIALS[0].icon,
  linkedin: SOCIALS[1].icon,
  facebook: SOCIALS[2].icon,
  x: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  ),
  tiktok: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z" />
    </svg>
  ),
  youtube: (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31 31 0 0 0 0 12a31 31 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31 31 0 0 0 24 12a31 31 0 0 0-.5-5.8zM9.6 15.6V8.4l6.2 3.6z" />
    </svg>
  ),
  website: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
    </svg>
  ),
};

const PARTNER_NAV_LINKS = [
  { id: 1, name: "Dashboard", url: "/dashboard" },
  { id: 2, name: "Disciplines", url: "/simulations" },
  { id: 3, name: "Portfolio", url: "/portfolio" },
  { id: 4, name: "Notifications", url: "/notifications" },
];

const PARTNER_HELP_LINKS = [
  { id: 1, name: "Help & Support", url: "/account/support" },
  { id: 2, name: "Platform Terms", url: "/legal/terms" },
  { id: 3, name: "Privacy Policy", url: "https://evidentize.io/privacy-policy" },
];

function ColumnHeading({ children }: { children: ReactNode }) {
  return (
    <p className="mb-6 text-[11px] font-semibold uppercase tracking-brand-lg text-teal">
      {children}
    </p>
  );
}

function FooterLinkList({ links }: { links: { id: number; name: string; url: string }[] }) {
  return (
    <ul className="flex flex-col gap-3">
      {links.map((link) => (
        <li key={link.id}>
          <a
            href={link.url}
            className="footer-link inline-block text-sm text-white/65 transition-transform hover:translate-x-0.5"
          >
            {link.name}
          </a>
        </li>
      ))}
    </ul>
  );
}

/**
 * Footer on a partner subdomain: the partner's own name, logo and socials
 * (from /partner/branding), the talent's own pages, and a "Powered by
 * Evidentize" line. No Evidentize marketing links, contacts or socials.
 */
function PartnerFooter({ branding }: { branding: PartnerBranding }) {
  const links = branding.social_links ?? {};
  const socials = SOCIAL_PLATFORMS.filter((p) => links[p.key]);
  return (
    <footer className="relative overflow-hidden bg-navy">
      <div aria-hidden="true" className="absolute inset-0 bg-black/40" />
      <div className="relative mx-auto max-w-[75rem] px-6 pb-12 pt-14">
        <div className="grid grid-cols-2 gap-x-8 gap-y-10 lg:grid-cols-[1.4fr_1fr_1fr]">
          <div className="col-span-2 flex flex-col gap-6 lg:col-span-1">
            {branding.logo_url_on_dark ? (
              // eslint-disable-next-line @next/next/no-img-element -- partner logos are arbitrary remote URLs
              <img
                src={branding.logo_url_on_dark}
                alt={branding.name}
                className="h-11 w-auto self-start object-contain"
              />
            ) : (
              <p className="text-lg font-bold text-white">{branding.name}</p>
            )}

            {socials.length > 0 && (
              <div>
                <p className="mb-3 text-xs text-white/50">Follow {branding.name}</p>
                <div className="flex flex-wrap gap-2.5">
                  {socials.map((p) => (
                    <a
                      key={p.key}
                      href={links[p.key]}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={p.label}
                      aria-label={p.label}
                      className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 text-white/75 transition-colors hover:border-teal hover:bg-teal hover:text-white"
                    >
                      {SOCIAL_ICONS[p.key]}
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>

          <nav aria-label="Footer navigation">
            <ColumnHeading>Navigation</ColumnHeading>
            <FooterLinkList links={PARTNER_NAV_LINKS} />
          </nav>

          <div>
            <ColumnHeading>Help</ColumnHeading>
            <FooterLinkList links={PARTNER_HELP_LINKS} />
          </div>
        </div>
      </div>

      <div className="relative border-t border-white/10">
        <div className="mx-auto flex max-w-[75rem] flex-col items-center justify-between gap-2 px-6 py-6 sm:flex-row">
          <p className="text-center text-xs text-white/40 sm:text-left">
            &copy; {new Date().getFullYear()} {branding.name}. All rights reserved.
          </p>
          <p className="text-center text-xs text-white/40">
            Powered by{" "}
            <a href="https://evidentize.io" target="_blank" rel="noopener noreferrer" className="hover:text-white/70">
              Evidentize
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}

export function Footer() {
  const branding = useBranding();
  if (branding) return <PartnerFooter branding={branding} />;
  return (
    <footer className="relative overflow-hidden bg-[#111d3d]">
      {/* Teal hairline — separates the footer from navy sections above it */}
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-teal/60 to-transparent"
      />

      <div className="mx-auto max-w-[75rem] px-6 pb-14 pt-16 md:pb-16 md:pt-20">
        <div className="grid grid-cols-2 gap-x-8 gap-y-12 lg:grid-cols-[1.4fr_1fr_1fr_1.3fr] lg:gap-10">

          {/* Brand + social — full row below lg */}
          <div className="col-span-2 flex flex-col gap-8 lg:col-span-1">
            {/* eslint-disable-next-line @next/next/no-img-element -- partner logos are arbitrary remote URLs */}
            <img
              src="/evidentize-logo-white.png"
              alt="Evidentize"
              className="h-11 w-auto self-start object-contain"
            />

            <div>
              <p className="mb-3 text-xs text-white/50">Follow Us</p>
              <div className="flex gap-2.5">
                {SOCIALS.map((s) => (
                  <a
                    key={s.name}
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={s.name}
                    aria-label={s.name}
                    className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 text-white/75 transition-colors hover:border-teal hover:bg-teal hover:text-white"
                  >
                    {s.icon}
                  </a>
                ))}
              </div>
            </div>
          </div>

          {/* Navigation */}
          <nav aria-label="Footer navigation">
            <ColumnHeading>Navigation</ColumnHeading>
            <FooterLinkList links={NAV_LINKS} />
          </nav>

          {/* Policies */}
          <div>
            <ColumnHeading>Policies</ColumnHeading>
            <FooterLinkList links={POLICY_LINKS} />
          </div>

          {/* Contact — full row below lg */}
          <div className="col-span-2 lg:col-span-1">
            <ColumnHeading>Contact</ColumnHeading>
            <div className="flex flex-col gap-3">
              {CONTACTS.map((c) => (
                <a
                  key={c.email}
                  href={`mailto:${c.email}`}
                  className="group block border border-white/10 px-4 py-3.5 transition-colors hover:border-teal/60 hover:bg-white/[0.03]"
                >
                  <span className="block text-[11px] uppercase tracking-brand-xs text-white/45">
                    {c.label}
                  </span>
                  <span className="mt-1 flex items-center justify-between gap-3 break-all text-sm font-medium text-white">
                    {c.email}
                    <span
                      aria-hidden="true"
                      className="shrink-0 text-teal transition-transform group-hover:translate-x-0.5"
                    >
                      →
                    </span>
                  </span>
                </a>
              ))}
            </div>
          </div>

        </div>
      </div>

      {/* Bottom bar — same content width as the columns above */}
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-[75rem] flex-col items-center justify-between gap-2 px-6 py-6 sm:flex-row">
          <p className="text-center text-xs text-white/40 sm:text-left">
            &copy; 2026 Evidentize Inc. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}
