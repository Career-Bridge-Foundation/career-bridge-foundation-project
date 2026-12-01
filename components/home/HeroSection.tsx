"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { User } from "@supabase/supabase-js";

const TRUST_SIGNALS = ["AI-evaluated feedback", "Shareable portfolio output"];

/** Decorative, text-free illustration of a verified portfolio card. */
function HeroVisual() {
  return (
    <div aria-hidden="true" className="relative mx-auto w-full max-w-[440px] lg:mx-0 lg:ml-auto">
      {/* Back card */}
      <div className="absolute inset-0 translate-x-6 translate-y-6 border border-white/10 bg-white/[0.03]" />

      {/* Main card */}
      <div className="relative border border-white/15 bg-white/[0.06] p-8 backdrop-blur-sm">
        <div className="flex items-center gap-4">
          <div className="h-12 w-12 rounded-full bg-gradient-to-br from-teal to-teal/40" />
          <div className="flex-1 space-y-2">
            <div className="h-2.5 w-2/3 rounded-full bg-white/40" />
            <div className="h-2 w-1/3 rounded-full bg-white/15" />
          </div>
        </div>

        <div className="mt-8 space-y-3">
          {[100, 86, 92, 64].map((w, i) => (
            <div key={i} className="h-2 rounded-full bg-white/10" style={{ width: `${w}%` }} />
          ))}
        </div>

        <div className="mt-8 grid grid-cols-3 gap-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="border border-white/10 p-3">
              <div className={`h-6 w-6 rounded-full ${i === 0 ? "bg-teal" : "bg-white/15"}`} />
              <div className="mt-3 h-1.5 w-full rounded-full bg-white/10" />
            </div>
          ))}
        </div>

        {/* Verified seal */}
        <div className="absolute -right-4 -top-4 flex h-14 w-14 items-center justify-center rounded-full bg-teal shadow-[0_8px_30px_rgba(13,148,136,0.45)]">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </div>
      </div>
    </div>
  );
}

export function HeroSection() {
  const [user, setUser] = useState<User | null>(null);
  const [portfolioSlug, setPortfolioSlug] = useState<string | null>(null);
  const [profileIncomplete, setProfileIncomplete] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => setUser(data.user));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => {
      setUser(session?.user ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    const supabase = createClient();

    supabase
      .from('portfolio_profiles')
      .select('slug')
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data?.slug) setPortfolioSlug(data.slug);
      });

    supabase
      .from('profiles')
      .select('full_name')
      .eq('id', user.id)
      .maybeSingle()
      .then(({ data }) => {
        const name = data?.full_name?.trim() ?? '';
        setProfileIncomplete(!name || name === 'Career Bridge Candidate');
      });
  }, [user?.id]);

  const firstName = (user?.user_metadata?.full_name ?? user?.email ?? "").split(" ")[0];

  const primary = user
    ? { href: "/simulations", label: "View Disciplines" }
    : { href: "/simulations", label: "View Disciplines" };
  const secondary = user
    ? { href: portfolioSlug ? `/portfolio/${portfolioSlug}` : "/portfolio", label: "View My Portfolio" }
    : { href: "#how-it-works", label: "See how it works" };

  return (
    <section className="relative overflow-hidden bg-navy px-6">
      {/* Background: dot grid + soft teal glow */}
      <div className="hero-dot-grid pointer-events-none absolute inset-0 opacity-60" />
      <div className="pointer-events-none absolute -right-40 top-1/4 h-[520px] w-[520px] rounded-full bg-teal/20 blur-[120px]" />

      <div className="relative mx-auto grid min-h-screen max-w-6xl grid-cols-1 items-center gap-16 pb-20 pt-32 lg:grid-cols-[1.3fr_0.7fr] lg:gap-12">
        <div>
          {/* Profile incomplete banner */}
          {user && profileIncomplete && (
            <a
              href="/account/profile?onboarding=1"
              className="home-rise group mb-10 flex items-center gap-3 border-l-2 border-teal bg-white/[0.06] px-4 py-3 transition-colors hover:bg-white/10"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="shrink-0 text-teal"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              <span className="flex-1 text-sm font-medium text-white">
                Complete your profile to start a simulation.
              </span>
              <span className="text-xs font-semibold uppercase tracking-brand-sm text-teal">
                Set up now →
              </span>
            </a>
          )}

          <span className="home-eyebrow home-rise">
            {user ? "Welcome Back" : "Portfolio Simulations"}
          </span>

          {/* Headline */}
          <h1
            className="home-rise mt-7 font-extrabold tracking-[-0.035em] text-white"
            style={{ fontSize: "clamp(2.5rem, 4.6vw, 3.75rem)", lineHeight: 1.04, animationDelay: "0.08s" }}
          >
            {user ? (
              <>
                <span className="block xl:whitespace-nowrap">Good to see you,</span>
                <span className="block text-teal xl:whitespace-nowrap">{firstName}.</span>
              </>
            ) : (
              <>
                <span className="block xl:whitespace-nowrap">Practice into proof.</span>
                <span className="block text-teal xl:whitespace-nowrap">Proof into portfolio.</span>
              </>
            )}
          </h1>

          {/* Subheading */}
          <p
            className="home-rise mt-8 max-w-[560px] text-lg font-light leading-[1.7] text-white/70"
            style={{ animationDelay: "0.16s" }}
          >
            {user
              ? "Pick up where you left off or start a new simulation to keep building your portfolio."
              : "Complete realistic workplace simulations, receive AI-evaluated feedback, and build a portfolio of evidence that employers actually trust."}
          </p>

          {/* CTAs */}
          <div className="home-rise mt-10 flex flex-col gap-3 sm:flex-row" style={{ animationDelay: "0.24s" }}>
            <a href={primary.href} className="home-btn home-btn-teal">
              {primary.label}
              <span className="home-btn-arrow" aria-hidden="true">→</span>
            </a>
            <a href={secondary.href} className="home-btn home-btn-ghost-light">
              {secondary.label}
            </a>
          </div>

          {/* Trust signals */}
          <ul
            className="home-rise mt-14 flex flex-col gap-4 border-t border-white/10 pt-8 sm:flex-row sm:gap-10"
            style={{ animationDelay: "0.32s" }}
          >
            {TRUST_SIGNALS.map((item) => (
              <li key={item} className="flex items-center gap-3 text-xs font-medium uppercase tracking-brand-sm text-white/60">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-teal/20 text-teal">
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                </span>
                {item}
              </li>
            ))}
          </ul>
        </div>

        <div className="home-rise hidden md:block" style={{ animationDelay: "0.2s" }}>
          <HeroVisual />
        </div>
      </div>
    </section>
  );
}
