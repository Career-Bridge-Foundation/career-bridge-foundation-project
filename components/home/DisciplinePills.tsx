import Link from "next/link";
import { getVisibleDisciplines } from "@/lib/entitlement/visibleDisciplines";
import type { Discipline } from "@/types";

/**
 * Home page discipline picker. Each available discipline links straight to
 * its own simulations page (d.href); coming-soon disciplines link to the
 * discipline index, where the waitlist lives. A partner's candidate sees only
 * their programme's disciplines; if that can't be resolved the section is
 * omitted rather than showing the full catalogue.
 */
export async function DisciplinePills() {
  let disciplines: Discipline[];
  try {
    ({ disciplines } = await getVisibleDisciplines());
  } catch (err) {
    console.error("[home] failed to load visible disciplines", err);
    return null;
  }
  if (disciplines.length === 0) return null;

  // Available disciplines first, so the tiles people can act on lead the grid.
  const ordered = [...disciplines].sort(
    (a, b) => Number(b.status === "available") - Number(a.status === "available")
  );

  // The CTA tile fills whatever is left of the grid's last row.
  const ctaSpan = [
    ordered.length % 2 === 0 ? "sm:col-span-2" : "sm:col-span-1",
    ["lg:col-span-3", "lg:col-span-2", "lg:col-span-1"][ordered.length % 3],
  ].join(" ");

  return (
    <section id="simulations" className="scroll-mt-20 bg-grey-bg px-6 py-28 md:py-36">
      <div className="mx-auto max-w-6xl">
        {/* Header row */}
        <div className="grid grid-cols-1 items-end gap-8 md:grid-cols-[1.2fr_0.8fr] md:gap-16">
          <div>
            <span className="home-eyebrow">Career Simulation Disciplines</span>
            <h2 className="home-h2 mt-6 text-navy">Prove Your Capability</h2>
          </div>
          <p className="text-base leading-[1.8] text-[#5b5b5b]">
            Choose a discipline to see its workplace simulations, built around real industry
            scenarios and verified by practitioners.
          </p>
        </div>

        {/* Tiles */}
        <div className="mt-14 grid grid-cols-1 gap-px border border-border-light bg-border-light sm:grid-cols-2 lg:grid-cols-3">
          {ordered.map((d, i) => {
            const href = d.status === "available" && d.href ? d.href : null;
            const index = String(i + 1).padStart(2, "0");

            return href ? (
              <Link
                key={d.id}
                href={href}
                title={`View ${d.name} simulations`}
                className="home-tile flex min-h-[104px] sm:min-h-[150px] flex-col justify-between bg-white p-7"
              >
                <div className="flex items-start justify-between">
                  <span className="text-xs font-semibold tracking-[0.08em] text-teal">{index}</span>
                  <svg
                    className="home-tile-arrow"
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <line x1="7" y1="17" x2="17" y2="7" />
                    <polyline points="7 7 17 7 17 17" />
                  </svg>
                </div>
                <span className="home-tile-name text-lg font-bold leading-snug tracking-[-0.01em]">
                  {d.name}
                </span>
              </Link>
            ) : (
              <Link
                key={d.id}
                href="/simulations"
                title={`${d.name} — coming soon`}
                className="flex min-h-[104px] sm:min-h-[150px] flex-col justify-between bg-white/60 p-7 transition-colors hover:bg-white"
              >
                <div className="flex items-start justify-between">
                  <span className="text-xs font-semibold tracking-[0.08em] text-[#bbb]">{index}</span>
                  <span className="text-[10px] font-semibold uppercase tracking-brand-sm text-[#aaa]">
                    Coming soon
                  </span>
                </div>
                <span className="text-lg font-bold leading-snug tracking-[-0.01em] text-[#9a9a9a]">
                  {d.name}
                </span>
              </Link>
            );
          })}

          {/* CTA tile */}
          <Link
            href="/simulations"
            className={`group flex min-h-[104px] sm:min-h-[150px] items-end justify-between gap-6 bg-navy p-7 transition-colors hover:bg-[#0f1b38] ${ctaSpan}`}
          >
            <span className="text-lg font-bold leading-snug tracking-[-0.01em] text-white">
              View All Disciplines
            </span>
            <span
              aria-hidden="true"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-teal text-white transition-transform group-hover:translate-x-1"
            >
              →
            </span>
          </Link>
        </div>
      </div>
    </section>
  );
}
