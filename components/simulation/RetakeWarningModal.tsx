'use client'

import { useState } from 'react'
import { Dialog } from '@/components/ui/Dialog'
import type { MyAttempt } from '@/hooks/useMyAttempts'

/**
 * Two-step warning shown before a candidate retakes an assessed simulation
 * they have already completed.
 *
 *   Step 1 — what they got last time + what a retake does.
 *   Step 2 — explicit "are you sure?" confirmation.
 *
 * The consequences described here are enforced server-side:
 *   - latest attempt overrides: lib/portfolio/highestVerdictBand.ts latestResult
 *   - earlier credential revoked when the retake is evaluated:
 *     lib/credentials/revokeSupersededCredential.ts (called from /api/evaluate)
 *   - a retake (after submission) starts a new activation: lib/access-control.ts hasIncompleteActivation
 */
export function RetakeWarningModal({
  open,
  onClose,
  onConfirm,
  simulationTitle,
  attempt,
}: {
  open: boolean
  onClose: () => void
  onConfirm: () => void
  simulationTitle: string
  attempt: MyAttempt
}) {
  // Mounted only while open (see SimulationCard), so every opening starts on step 1.
  const [step, setStep] = useState<1 | 2>(1)

  const attemptedOn = new Date(attempt.evaluatedAt).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

  return (
    <Dialog open={open} onClose={onClose}>
      {step === 1 ? (
        <div className="space-y-5">
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-amber-600">
              You&apos;ve attempted this simulation before
            </p>
            <h2 className="text-lg font-bold leading-snug text-navy">{simulationTitle}</h2>
          </div>

          {/* Previous result */}
          <div className="rounded-lg border border-slate-200 bg-grey-bg p-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-[#888]">
              Your current result
            </p>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-xl font-bold text-navy">{attempt.verdictBand}</span>
              {attempt.overallScore !== null && (
                <span className="text-sm text-[#555]">Score: {attempt.overallScore}</span>
              )}
            </div>
            <p className="mt-1 text-xs text-[#888]">
              Completed {attemptedOn}
              {attempt.attemptCount > 1 && ` · ${attempt.attemptCount} attempts so far`}
            </p>
            <a
              href={`/simulate/${attempt.simulationSlug}/results?session_id=${encodeURIComponent(attempt.sessionId)}`}
              className="mt-3 inline-block text-sm font-medium text-teal hover:underline"
            >
              View these results →
            </a>
          </div>

          {/* Consequences */}
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-900">
            <p className="mb-2 font-semibold">If you retake and submit this simulation:</p>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                Your new result <strong>replaces</strong> your current {attempt.verdictBand} result,
                including on your portfolio, even if the new result is lower.
              </li>
              {attempt.hasCredential ? (
                <li>
                  Your current certificate will be <strong>revoked and no longer valid</strong>. A new
                  certificate is only available if your new attempt passes.
                </li>
              ) : (
                <li>A certificate is only available if your new attempt passes.</li>
              )}
              <li>Starting a retake may use an assessment credit.</li>
            </ul>
            <p className="mt-3 text-xs text-amber-800">
              Nothing changes until you submit. If you start a retake but don&apos;t submit it, your
              current result and certificate stay as they are.
            </p>
          </div>

          <div className="flex flex-col-reverse gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-md border border-slate-200 px-5 py-2.5 text-sm font-semibold text-navy hover:bg-slate-50"
            >
              Keep my result
            </button>
            <button
              type="button"
              onClick={() => setStep(2)}
              className="cursor-pointer rounded-md bg-navy px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90"
            >
              Continue to retake
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-red-600">
              Confirm retake
            </p>
            <h2 className="text-lg font-bold leading-snug text-navy">
              Are you sure you want to redo this simulation?
            </h2>
          </div>

          <p className="text-sm leading-relaxed text-[#555]">
            When you submit your retake, your {attempt.verdictBand} result
            {attempt.hasCredential ? ' and its certificate' : ''} will be replaced. This can&apos;t
            be undone.
          </p>

          <div className="flex flex-col-reverse gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="cursor-pointer rounded-md border border-slate-200 px-5 py-2.5 text-sm font-semibold text-navy hover:bg-slate-50"
            >
              Go back
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className="cursor-pointer rounded-md bg-red-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-700"
            >
              Yes, retake simulation
            </button>
          </div>
        </div>
      )}
    </Dialog>
  )
}
