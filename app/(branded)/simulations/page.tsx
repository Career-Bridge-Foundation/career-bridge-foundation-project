import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { DisciplineCard } from "@/components/simulation/DisciplineCard";
import { WaitlistButton } from "@/components/simulation/WaitlistModal";
import { getVisibleDisciplines, type VisibleDisciplines } from "@/lib/entitlement/visibleDisciplines";

export default async function SimulationsPage() {
  // null = couldn't load. Never fall back to the full catalogue: a partner's
  // candidate must not see disciplines outside their programme.
  let visible: VisibleDisciplines | null = null;
  try {
    visible = await getVisibleDisciplines();
  } catch (err) {
    console.error("[simulations] failed to load visible disciplines", err);
  }
  const names = visible?.scoped ? visible.disciplines.map((d) => d.name) : undefined;

  return (
    <div className="min-h-screen">
      <Header />

      {/* ── PAGE HEADER ─────────────────────────────────────── */}
      <section className="relative px-6 pt-40 pb-24 bg-navy">
        <div className="hero-dot-grid absolute inset-0 pointer-events-none" />
        <div className="relative max-w-6xl mx-auto">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-8 h-px bg-teal" />
            <span className="text-xs font-medium uppercase text-teal tracking-brand-xl">
              Evidentize Portfolio Simulations
            </span>
          </div>
          <h1 className="font-bold text-white text-[clamp(2rem,4vw,3.25rem)] leading-hero mb-5">
            Choose Your Discipline
          </h1>
          <p className="text-base font-light text-white/70 leading-[1.75] md:whitespace-nowrap">
            Select a discipline, browse real industry simulations, and build verified portfolio
            evidence for employers.
          </p>
        </div>
      </section>

      {/* ── DISCIPLINES GRID ────────────────────────────────── */}
      <section className="px-6 py-20 bg-grey-bg">
        <div className="max-w-6xl mx-auto">
          <h2 className="text-2xl font-bold text-navy mb-12">
            Prove Your Capabilities by Job Role
          </h2>
          {!visible ? (
            <p className="text-base text-[#555]">
              We couldn&apos;t load your disciplines right now. Please refresh the page.
            </p>
          ) : visible.disciplines.length === 0 ? (
            <p className="text-base text-[#555]">
              No disciplines have been assigned to your programme yet. Contact your programme for
              access.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-px bg-border-light">
              {visible.disciplines.map((d) => (
                <DisciplineCard key={d.id} discipline={d} waitlistDisciplines={names} />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ── DON'T SEE YOUR DISCIPLINE ─────────────────────────
          Hidden from partner candidates: its form lists every discipline. */}
      {visible && !visible.scoped && <section className="py-24 px-6 text-center bg-navy">
        <div className="max-w-xl mx-auto flex flex-col items-center gap-6">
          <h2 className="text-3xl md:text-4xl font-bold text-white leading-heading">
            Don&apos;t see your discipline?
          </h2>
          <p className="text-base font-light text-white/[0.68] leading-[1.8]">
            We are constantly expanding our simulation library. Get notified when new disciplines
            launch.
          </p>
          <WaitlistButton />
        </div>
      </section>}

      <Footer />
    </div>
  );
}
