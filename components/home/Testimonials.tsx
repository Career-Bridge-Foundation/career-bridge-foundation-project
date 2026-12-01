const testimonials = [
  {
    quote:
      "Evidentize has been a turning point in my career. The simulated work gave me the opportunity to apply agile principles in real projects, sharpen my coaching and facilitation skills, and accelerate my development in a way traditional learning never could.",
    name: "Henry A.",
    role: "Scrum Master",
  },
  {
    quote:
      "The simulated work experience had a real impact on my skills. I improved my time management, built my communication confidence, and worked across more formats and platforms than I ever had before. It changed how I show up professionally.",
    name: "Olena A.",
    role: "Product Interaction Designer",
  },
  {
    quote:
      "From day one I was trusted with real responsibilities. The hands-on experience I gained is something I would not trade for anything. It built my confidence, pushed me out of my comfort zone, and gave me practical skills no textbook could have taught me.",
    name: "Sanyu S.",
    role: "HR and Performance Analyst",
  },
];

function initials(name: string) {
  return name
    .replace(/\./g, "")
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function Attribution({ name, role, dark }: { name: string; role: string; dark?: boolean }) {
  return (
    <div className="flex items-center gap-4">
      <span
        aria-hidden="true"
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
          dark ? "bg-teal text-white" : "bg-navy/[0.06] text-navy"
        }`}
      >
        {initials(name)}
      </span>
      <div>
        <span className={`block text-sm font-bold ${dark ? "text-white" : "text-navy"}`}>{name}</span>
        <span className={`mt-0.5 block text-xs uppercase tracking-brand-sm ${dark ? "text-white/50" : "text-[#999]"}`}>
          {role}
        </span>
      </div>
    </div>
  );
}

function QuoteMark({ className }: { className: string }) {
  return (
    <svg className={className} width="36" height="28" viewBox="0 0 36 28" fill="currentColor" aria-hidden="true">
      <path d="M0 28V17.2C0 7.6 4.9 1.9 14.6 0l1.6 3.9C10.6 5.6 8 8.8 7.8 13.6H15V28H0Zm20.8 0V17.2C20.8 7.6 25.7 1.9 35.4 0L37 3.9c-5.6 1.7-8.2 4.9-8.4 9.7h7.2V28H20.8Z" />
    </svg>
  );
}

export function Testimonials() {
  const [featured, ...rest] = testimonials;

  return (
    <section className="bg-white px-6 py-28 md:py-36">
      <div className="mx-auto max-w-6xl">
        <span className="home-eyebrow">Candidate Stories</span>
        <h2 className="home-h2 mt-6 text-navy">What candidates say</h2>

        <div className="mt-14 grid grid-cols-1 gap-6 lg:grid-cols-[1.25fr_1fr]">
          {/* Featured */}
          <figure className="flex flex-col justify-between bg-navy p-10 md:p-14">
            <div>
              <QuoteMark className="text-teal" />
              <blockquote className="mt-8 text-xl font-medium leading-[1.6] tracking-[-0.01em] text-white md:text-2xl md:leading-[1.55]">
                {featured.quote}
              </blockquote>
            </div>
            <figcaption className="mt-12 border-t border-white/10 pt-8">
              <Attribution name={featured.name} role={featured.role} dark />
            </figcaption>
          </figure>

          {/* Supporting */}
          <div className="grid grid-cols-1 gap-6">
            {rest.map(({ quote, name, role }) => (
              <figure key={name} className="flex flex-col justify-between border border-border-light bg-white p-8 md:p-10">
                <div>
                  <QuoteMark className="h-5 w-auto text-teal/70" />
                  <blockquote className="mt-5 text-base leading-[1.75] text-[#444]">{quote}</blockquote>
                </div>
                <figcaption className="mt-8">
                  <Attribution name={name} role={role} />
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
