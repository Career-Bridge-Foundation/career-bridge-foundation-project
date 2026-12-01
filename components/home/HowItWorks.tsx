import Link from "next/link";

const steps = [
  {
    num: "01",
    title: "Enter your simulation",
    desc: "You land inside a realistic workplace scenario at a simulated organisation built around your chosen discipline. Watch the project briefing from a senior colleague, understand the scenario context, and the task or expected deliverable you have been given.",
  },
  {
    num: "02",
    title: "Do the work",
    desc: "Complete your tasks as you would working within your simulated organisation. Provide your completed work as written responses, upload documents, or share deliverables from your preferred tools. You demonstrate your thinking, mindset and approach, not just answers.",
  },
  {
    num: "03",
    title: "Prove Your Work Experience",
    desc: "Receive a detailed evaluation breakdown and feedback on your completed simulation tasks. You will obtain shareable evidence for your digital portfolio and a verifiable digital credential that employers can trust.",
  },
];

export function HowItWorks() {
  return (
    <section id="how-it-works" className="scroll-mt-20 bg-white px-6 py-28 md:py-36">
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-14 lg:grid-cols-[0.8fr_1.2fr] lg:gap-24">
        {/* Heading — sticks while the steps scroll past on desktop */}
        <div className="lg:sticky lg:top-32 lg:self-start">
          <span className="home-eyebrow">The Process</span>
          <h2 className="home-h2 mt-6 text-navy">How it works</h2>
          <div className="mt-10 hidden h-px w-24 bg-border-light lg:block" />
          <Link
            href="/how-it-works"
            className="group mt-8 inline-flex items-center gap-2 text-sm font-semibold text-teal"
          >
            Read the full guide
            <span aria-hidden="true" className="transition-transform group-hover:translate-x-1">→</span>
          </Link>
        </div>

        {/* Timeline */}
        <ol className="relative">
          {/* Vertical rule */}
          <div aria-hidden="true" className="absolute bottom-6 left-[27px] top-6 w-px bg-border-light" />

          {steps.map(({ num, title, desc }, i) => (
            <li key={num} className={`relative flex gap-8 ${i < steps.length - 1 ? "pb-14" : ""}`}>
              <span className="relative z-10 flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-border-light bg-white text-sm font-bold tracking-[0.04em] text-navy">
                {num}
              </span>
              <div className="pt-3">
                <h3 className="text-xl font-bold leading-snug tracking-[-0.01em] text-navy md:text-2xl">
                  {title}
                </h3>
                <p className="mt-4 max-w-[560px] text-base leading-[1.8] text-[#5b5b5b]">{desc}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
