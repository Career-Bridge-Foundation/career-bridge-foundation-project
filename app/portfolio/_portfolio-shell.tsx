import Link from 'next/link'
import { Header } from '@/components/layout/Header'
import { Footer } from '@/components/layout/Footer'

/**
 * Frame for the talent's own portfolio pages (/portfolio and /portfolio/edit):
 * the same navbar, footer and background as the rest of their area.
 *
 * The public /portfolio/[slug] page deliberately doesn't use this. Employers
 * see it like a CV, so it stays free of site navigation.
 */
export function PortfolioShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-grey-bg">
      <Header variant="solid" />
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 pb-24 pt-28">{children}</main>
      <Footer />
    </div>
  )
}

export function EmptyPortfolio() {
  return (
    <PortfolioShell>
      <h1 className="text-2xl font-bold leading-heading text-navy md:text-3xl">
        You don&apos;t have a portfolio yet
      </h1>
      <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#555]">
        Complete your first simulation and get a result to create your portfolio. You can then edit it
        here and share it with employers.
      </p>
      <Link
        href="/simulations"
        className="mt-6 inline-flex rounded-md bg-navy px-6 py-3 text-sm font-semibold text-white hover:opacity-90"
      >
        Browse simulations
      </Link>
    </PortfolioShell>
  )
}
