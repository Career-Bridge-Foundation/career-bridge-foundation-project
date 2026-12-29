import { Header } from '@/components/layout/Header'

/** Shown straight away while the Dashboard's data loads. */
export default function DashboardLoading() {
  return (
    <div className="flex min-h-screen flex-col bg-grey-bg">
      <Header variant="solid" />
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 pb-24 pt-28" aria-busy="true">
        <p className="sr-only" role="status">Loading your dashboard</p>
        <div className="animate-pulse motion-reduce:animate-none" aria-hidden="true">
          <div className="h-8 w-64 rounded bg-slate-200" />
          <div className="mt-3 h-4 w-80 max-w-full rounded bg-slate-200" />
          <div className="mt-8 h-44 rounded-lg bg-slate-200" />
          <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-3">
            {[0, 1, 2].map((i) => <div key={i} className="h-56 rounded-lg bg-white" />)}
          </div>
        </div>
      </main>
    </div>
  )
}
