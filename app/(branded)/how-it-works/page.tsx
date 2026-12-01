import type { Metadata } from "next";
import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";

export const metadata: Metadata = {
  title: "How It Works",
  description:
    "How portfolio simulations work: choose a discipline, complete a realistic workplace simulation, get AI-evaluated feedback and earn verified portfolio evidence.",
};

/*
 * Content mirrors how the platform actually behaves — keep it in sync:
 *   access + unlocks ........ components/simulation/AssessmentPackModal.tsx (CREDIT_UNLOCKS)
 *   practice trials ......... components/simulation/PracticeFeedbackScreen.tsx
 *   verdict bands ........... lib/verdict-bands.ts; credential bands in app/api/certifier/issue/route.ts
 *   retakes ................. lib/credentials/revokeSupersededCredential.ts, RetakeWarningModal.tsx
 *   portfolio controls ...... lib/portfolio/displaySettings.ts
 */

const JOURNEY = [
  {
    num: "01",
    title: "Choose a discipline",
    body: "Pick the job role you want to prove: product management, project management, cyber security, business analysis, virtual assistance and more. Simulations are pitched at Foundation, Practitioner or Advanced level.",
    points: ["Simulations set at realistic organisations", "Clear difficulty level on every simulation"],
  },
  {
    num: "02",
    title: "Get access",
    body: "Where one is available, try a free Practice Trial to get a feel for the format, or unlock an assessed simulation with an Assessment Credit. If you joined through a training provider or academic programme, your access may already be sponsored.",
    points: ["Practice Trials are free and unlimited", "One Assessment Credit unlocks one assessed attempt"],
  },
  {
    num: "03",
    title: "Enter the scenario",
    body: "Watch the video briefing from a senior colleague, read the scenario brief, and get to know the organisation, its constraints and what is being asked of you.",
    points: ["Video briefing and full scenario brief", "Organisations are fictional, so the work is yours alone"],
  },
  {
    num: "04",
    title: "Do the work",
    body: "Complete each task as you would on the job. Write your response, upload documents, or link deliverables from the tools you already use. The AI Simulation Assistant is on hand if you need to clarify the scenario, and your progress saves as you go.",
    points: ["Written responses, file uploads and links", "Leave and come back to finish an unsubmitted attempt"],
  },
  {
    num: "05",
    title: "Get evaluated",
    body: "When you submit, your work is assessed against the simulation's competency rubric. You receive an overall verdict band, task-by-task feedback, your strengths, areas to develop and a Readiness Score.",
    points: ["Judged on reasoning and approach, not word count", "Detailed feedback on every task"],
  },
  {
    num: "06",
    title: "Prove it",
    body: "Publish your results and evidence to your shareable portfolio, earn a digitally verifiable credential when you pass, and generate CV and LinkedIn wording that describes what you actually did.",
    points: ["Portfolio evidence employers can open", "Verifiable credential for Pass and above"],
  },
];

const COMPARISON: { feature: string; practice: boolean; assessed: boolean }[] = [
  { feature: "The scenario brief and task set", practice: true, assessed: true },
  { feature: "AI Simulation Assistant", practice: false, assessed: true },
  { feature: "Quick qualitative feedback", practice: true, assessed: true },
  { feature: "AI competency assessment and detailed feedback", practice: false, assessed: true },
  { feature: "Verdict band and Readiness Score", practice: false, assessed: true },
  { feature: "AI Voice Debrief", practice: false, assessed: true },
  { feature: "Portfolio evidence publication", practice: false, assessed: true },
  { feature: "Digitally verifiable credential", practice: false, assessed: true },
  { feature: "CV and LinkedIn script generation", practice: false, assessed: true },
];

const BANDS = [
  { name: "Distinction", desc: "Exceptional work that goes beyond what the role requires.", credential: true },
  { name: "Merit", desc: "Strong, well-reasoned work across the competencies assessed.", credential: true },
  { name: "Pass", desc: "Work that meets the standard expected in the role.", credential: true },
  { name: "Borderline", desc: "Close to the standard, with specific gaps to address.", credential: false },
  { name: "Did Not Pass", desc: "Not yet at the standard; your feedback shows what to work on.", credential: false },
];

const AFTER = [
  {
    title: "Debrief your thinking",
    body: "After your results, you can talk through your work with an AI voice agent. It turns the conversation into a short reflection on your approach, what you would do differently and what you learned. You review it, and choose whether it appears on your portfolio.",
  },
  {
    title: "Control your portfolio",
    body: "Choose a portfolio style and how your simulations are laid out, then decide what is shown: results, certificates, your thought process and your work. Hide any simulation, or switch a whole section off.",
  },
  {
    title: "Retake when you are ready",
    body: "You can retake an assessed simulation. Your newest submitted attempt replaces the previous result everywhere, and a certificate from the earlier attempt is revoked. You are shown your current result and asked to confirm twice before a retake starts.",
  },
];

function Check({ on }: { on: boolean }) {
  return on ? (
    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-teal text-white">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polyline points="20 6 9 17 4 12" />
      </svg>
      <span className="sr-only">Included</span>
    </span>
  ) : (
    <span className="inline-flex h-6 w-6 items-center justify-center text-[#c4c4c4]">
      <span aria-hidden="true">—</span>
      <span className="sr-only">Not included</span>
    </span>
  );
}

export default function HowItWorksPage() {
  return (
    <div className="min-h-screen">
      <Header />

      {/* ── HERO ─────────────────────────────────────────────── */}
      <section className="relative overflow-hidden bg-navy px-6 pb-24 pt-40 md:pb-28">
        <div className="hero-dot-grid pointer-events-none absolute inset-0 opacity-60" />
        <div className="pointer-events-none absolute -right-40 top-10 h-[460px] w-[460px] rounded-full bg-teal/20 blur-[120px]" />
        <div className="relative mx-auto max-w-6xl">
          <span className="home-eyebrow home-rise">How It Works</span>
          <h1
            className="home-rise mt-7 max-w-[820px] font-extrabold tracking-[-0.035em] text-white"
            style={{ fontSize: "clamp(2.4rem, 5vw, 4rem)", lineHeight: 1.05, animationDelay: "0.08s" }}
          >
            From workplace simulation to <span className="text-teal">verified evidence.</span>
          </h1>
          <p
            className="home-rise mt-8 max-w-[620px] text-lg font-light leading-[1.75] text-white/70"
            style={{ animationDelay: "0.16s" }}
          >
            Evidentize puts you inside a realistic job scenario, assesses the work you produce, and
            turns it into portfolio evidence and a credential employers can verify. Here is exactly
            what happens, step by step.
          </p>
          <div className="home-rise mt-10 flex flex-col gap-3 sm:flex-row" style={{ animationDelay: "0.24s" }}>
            <Link href="/simulations" className="home-btn home-btn-teal">
              View Disciplines
              <span className="home-btn-arrow" aria-hidden="true">→</span>
            </Link>
            <a href="#journey" className="home-btn home-btn-ghost-light">
              See the steps
            </a>
          </div>
        </div>
      </section>

      {/* ── THE JOURNEY ──────────────────────────────────────── */}
      <section id="journey" className="scroll-mt-20 bg-white px-6 py-28 md:py-36">
        <div className="mx-auto max-w-6xl">
          <div className="grid grid-cols-1 items-end gap-8 md:grid-cols-[1.2fr_0.8fr] md:gap-16">
            <div>
              <span className="home-eyebrow">The Journey</span>
              <h2 className="home-h2 mt-6 text-navy">Six steps, start to finish</h2>
            </div>
            <p className="text-base leading-[1.8] text-[#5b5b5b]">
              Every assessed simulation follows the same path, whichever discipline you choose.
            </p>
          </div>

          <ol className="mt-16 grid grid-cols-1 gap-px border border-border-light bg-border-light md:grid-cols-2 lg:grid-cols-3">
            {JOURNEY.map((step) => (
              <li key={step.num} className="flex flex-col bg-white p-8 md:p-10">
                <span className="text-sm font-bold tracking-[0.04em] text-teal">{step.num}</span>
                <h3 className="mt-5 text-xl font-bold leading-snug tracking-[-0.01em] text-navy">
                  {step.title}
                </h3>
                <p className="mt-4 flex-1 text-[15px] leading-[1.8] text-[#5b5b5b]">{step.body}</p>
                <ul className="mt-7 space-y-2 border-t border-border-light pt-6">
                  {step.points.map((p) => (
                    <li key={p} className="flex gap-2.5 text-sm text-navy">
                      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-teal" aria-hidden="true" />
                      {p}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ── PRACTICE VS ASSESSED ─────────────────────────────── */}
      <section className="bg-grey-bg px-6 py-28 md:py-36">
        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-14 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20">
          <div className="lg:sticky lg:top-32 lg:self-start">
            <span className="home-eyebrow">Practice or Assessed</span>
            <h2 className="home-h2 mt-6 text-navy">Try it free, then make it count</h2>
            <p className="mt-6 text-base leading-[1.8] text-[#5b5b5b]">
              Practice Trials are free and unlimited, with quick feedback on your strengths and
              areas to develop. They are not a professional assessment, so they carry no band or
              score and do not predict an assessed result.
            </p>
            <p className="mt-4 text-base leading-[1.8] text-[#5b5b5b]">
              An assessed simulation uses one Assessment Credit and unlocks everything below. If
              you start one and leave before submitting, you can come back and finish it without
              using another credit.
            </p>
          </div>

          <div className="min-w-0 border border-border-light bg-white">
            <table className="w-full table-fixed text-left">
              <thead>
                <tr className="border-b border-border-light">
                  <th scope="col" className="px-4 py-5 text-[10px] font-semibold uppercase tracking-brand-sm text-[#888] sm:px-6 sm:text-xs">
                    What you get
                  </th>
                  <th scope="col" className="w-[84px] px-1 py-5 text-center text-[10px] font-semibold uppercase tracking-brand-xs text-[#888] sm:w-28 sm:px-4 sm:text-xs sm:tracking-brand-sm">
                    Practice
                  </th>
                  <th scope="col" className="w-[84px] bg-navy px-1 py-5 text-center text-[10px] font-semibold uppercase tracking-brand-xs text-white sm:w-28 sm:px-4 sm:text-xs sm:tracking-brand-sm">
                    Assessed
                  </th>
                </tr>
              </thead>
              <tbody>
                {COMPARISON.map((row) => (
                  <tr key={row.feature} className="border-b border-border-light last:border-b-0">
                    <th scope="row" className="px-4 py-4 text-[13px] font-medium leading-snug text-navy sm:px-6 sm:text-sm">
                      {row.feature}
                    </th>
                    <td className="px-1 py-4 text-center sm:px-4">
                      <Check on={row.practice} />
                    </td>
                    <td className="bg-navy/[0.03] px-1 py-4 text-center sm:px-4">
                      <Check on={row.assessed} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* ── VERDICT BANDS ────────────────────────────────────── */}
      <section className="bg-white px-6 py-28 md:py-36">
        <div className="mx-auto max-w-6xl">
          <div className="grid grid-cols-1 items-end gap-8 md:grid-cols-[1.2fr_0.8fr] md:gap-16">
            <div>
              <span className="home-eyebrow">Your Result</span>
              <h2 className="home-h2 mt-6 text-navy">Verdict bands, not just a number</h2>
            </div>
            <p className="text-base leading-[1.8] text-[#5b5b5b]">
              Your overall result is given as a verdict band, so employers see the standard you
              reached. Pass or above earns a digitally verifiable credential.
            </p>
          </div>

          <div className="mt-14 grid grid-cols-1 gap-px border border-border-light bg-border-light sm:grid-cols-2 lg:grid-cols-5">
            {BANDS.map((b) => (
              <div key={b.name} className={`flex flex-col p-7 ${b.credential ? "bg-white" : "bg-grey-bg"}`}>
                <span className={`text-lg font-bold tracking-[-0.01em] ${b.credential ? "text-navy" : "text-[#777]"}`}>
                  {b.name}
                </span>
                <p className="mt-3 flex-1 text-sm leading-[1.7] text-[#666]">{b.desc}</p>
                <span
                  className={`mt-6 inline-flex items-center gap-2 self-start text-[11px] font-semibold uppercase tracking-brand-xs ${
                    b.credential ? "text-teal" : "text-[#aaa]"
                  }`}
                >
                  {b.credential ? "Credential issued" : "No credential"}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── AFTER YOUR RESULTS ───────────────────────────────── */}
      <section className="bg-grey-bg px-6 py-28 md:py-36">
        <div className="mx-auto max-w-6xl">
          <span className="home-eyebrow">After Your Results</span>
          <h2 className="home-h2 mt-6 text-navy">Reflect, showcase and improve</h2>

          <div className="mt-14 grid grid-cols-1 gap-6 md:grid-cols-3">
            {AFTER.map((item, i) => (
              <div key={item.title} className="border border-border-light bg-white p-8 md:p-10">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-navy text-sm font-bold text-white">
                  {i + 1}
                </span>
                <h3 className="mt-6 text-xl font-bold leading-snug tracking-[-0.01em] text-navy">
                  {item.title}
                </h3>
                <p className="mt-4 text-[15px] leading-[1.8] text-[#5b5b5b]">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── CTA ──────────────────────────────────────────────── */}
      <section className="relative overflow-hidden bg-navy px-6 py-24 md:py-28">
        <div className="hero-dot-grid pointer-events-none absolute inset-0 opacity-40" />
        <div className="relative mx-auto flex max-w-6xl flex-col items-start justify-between gap-10 md:flex-row md:items-center">
          <div>
            <h2 className="home-h2 text-white">Ready to build your evidence?</h2>
            <p className="mt-4 max-w-[520px] text-lg font-light leading-[1.75] text-white/70">
              Choose a discipline to see its simulations and get started.
            </p>
          </div>
          <Link href="/simulations" className="home-btn home-btn-teal shrink-0">
            View Disciplines
            <span className="home-btn-arrow" aria-hidden="true">→</span>
          </Link>
        </div>
      </section>

      <Footer />
    </div>
  );
}
