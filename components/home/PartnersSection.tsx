export function PartnersSection() {
  return (
    <section className="relative overflow-hidden bg-navy px-6 py-28 md:py-32">
      <div className="hero-dot-grid pointer-events-none absolute inset-0 opacity-40" />
      <div className="pointer-events-none absolute -left-40 bottom-0 h-[420px] w-[420px] rounded-full bg-teal/15 blur-[120px]" />

      <div className="relative mx-auto grid max-w-6xl grid-cols-1 items-center gap-12 lg:grid-cols-2 lg:gap-24">
        <div>
          <span className="home-eyebrow">Our Partners</span>
          <h2 className="home-h2 mt-6 text-white">
            Trusted by Academic and Professional Training Institutions
          </h2>
        </div>

        <div className="lg:border-l lg:border-white/10 lg:pl-16">
          <p className="text-lg font-light leading-[1.8] text-white/70">
            Evidentize works with leading academic institutions and professional
            training organisations to deliver portfolio simulations that help candidates
            demonstrate real-world capability and stand out in competitive job markets.
          </p>

          <span className="mt-10 inline-flex items-center gap-3 border border-white/25 px-5 py-3 text-xs font-semibold uppercase tracking-brand-sm text-white">
            <span className="h-1.5 w-1.5 rounded-full bg-teal" aria-hidden="true" />
            Academic &amp; Professional Training Institutions
          </span>
        </div>
      </div>
    </section>
  );
}
