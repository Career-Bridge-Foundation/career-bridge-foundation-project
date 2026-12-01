"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Simulation } from "@/types";
import { AssessmentPackModal } from "@/components/simulation/AssessmentPackModal";
import { NoAccessModal } from "@/components/simulation/NoAccessModal";
import { RetakeWarningModal } from "@/components/simulation/RetakeWarningModal";
import { hasIncompleteActivation } from "@/lib/access-control";
import { useMyAttempt } from "@/hooks/useMyAttempts";
import { resultVerdictColor } from "@/lib/result-verdict-colors";

interface SimulationCardProps {
  simulation: Simulation;
  hasAccess: boolean | null;
}

export function SimulationCard({ simulation: sim, hasAccess }: SimulationCardProps) {
  const router = useRouter();
  const [modalOpen, setModalOpen] = useState(false);
  const [noAccessOpen, setNoAccessOpen] = useState(false);

  const isAssessed = sim.simulation_type === "assessed";
  const [checkingResume, setCheckingResume] = useState(false);
  const [retakeOpen, setRetakeOpen] = useState(false);
  // The candidate's current (latest) result for this simulation, if any.
  // Only assessed simulations count as "completed" — practice runs are
  // stored separately and never produce evaluation_results rows.
  const { attempt, loading: attemptLoading } = useMyAttempt(sim.slug);
  const completed = isAssessed ? attempt : null;
  // Same colour the results page uses for this grade.
  const verdictColor = completed ? resultVerdictColor(completed.verdictBand) : null;

  async function handleStart() {
    if (hasAccess === null || checkingResume) return; // still loading access state

    if (isAssessed && sim.simulation_uuid) {
      // A credit already unlocked this simulation and it's still
      // unsubmitted — resume it for free instead of reopening the paywall.
      // Only a genuine retake (after the candidate submits) should charge
      // another credit. See lib/access-control.ts hasIncompleteActivation.
      setCheckingResume(true);
      const resumable = await hasIncompleteActivation(sim.simulation_uuid);
      setCheckingResume(false);
      if (resumable) {
        router.push(`/simulations/${sim.discipline}/${sim.slug}`);
        return;
      }

      // Already completed: warn (two steps) before starting a retake. The
      // resume check above runs first, so a retake the candidate already
      // confirmed and started isn't warned about again.
      if (completed) {
        setRetakeOpen(true);
        return;
      }

      proceedToAssessedStart();
      return;
    }

    if (!isAssessed) {
      // Practice Trials: free, unlimited, no entitlement check at all
      // (Spec 14 decision 2) — never route through the /no-access guard.
      router.push(`/practice/${sim.slug}`);
      return;
    }

    // Assessed without a resolved UUID yet: old route guard
    router.push(
      hasAccess
        ? `/simulations/${sim.discipline}/${sim.slug}`
        : "/no-access"
    );
  }

  function proceedToAssessedStart() {
    // No discipline access from their programme (Spec 20): explain that,
    // rather than offering codes or a purchase. Checked after the resume
    // path in handleStart so an attempt started before access was removed
    // can still be finished.
    if (!hasAccess) {
      setNoAccessOpen(true);
      return;
    }

    // Otherwise: show the Assessment Pack modal.
    // The modal handles all credit scenarios (balance_first, balance_repeat, no_balance).
    setModalOpen(true);
  }

  function handleRetakeConfirmed() {
    setRetakeOpen(false);
    proceedToAssessedStart();
  }

  function handleActivated(_activationId: string) {
    setModalOpen(false);
    router.push(`/simulations/${sim.discipline}/${sim.slug}`);
  }

  return (
    <>
      <div
        className={completed ? "bg-white flex flex-col p-8 border-l-4" : "bg-white flex flex-col p-8"}
        style={verdictColor ? { borderLeftColor: verdictColor } : undefined}
      >
        {/* Practice badge — distinction must be legible before Start (Spec 14) */}
        {!isAssessed && (
          <span className="self-start mb-3 text-[10px] font-semibold uppercase tracking-brand-xs px-2.5 py-1 bg-teal/10 text-teal">
            Free Practice
          </span>
        )}

        {/* Completed badge — lets candidates spot what they've already done */}
        {completed && (
          <span
            className="self-start mb-3 inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-brand-xs px-2.5 py-1 text-white"
            style={{ backgroundColor: verdictColor ?? undefined }}
          >
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="20 6 9 17 4 12" />
            </svg>
            Completed · {completed.verdictBand}
          </span>
        )}

        {/* Title + company */}
        <h3 className="text-base font-bold text-navy leading-[1.35] mb-1">{sim.title}</h3>
        <p className="text-xs text-[#888] mb-4">
          {sim.company} &middot; {sim.industry}
        </p>

        {/* Description */}
        <p className="text-sm text-[#555] leading-[1.75] flex-1">{sim.description}</p>

        {/* Divider + bottom row */}
        <div className="mt-6 pt-5 flex items-center justify-between border-t border-border-light">
          <span className="flex items-center gap-1.5 text-xs text-[#999]">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
            {sim.time}
          </span>
          <button
            onClick={handleStart}
            disabled={hasAccess === null || checkingResume || attemptLoading}
            className="text-sm font-medium text-teal hover:underline disabled:opacity-40 cursor-pointer"
          >
            {completed ? "Retake Simulation →" : "Start Simulation →"}
          </button>
        </div>
      </div>

      {completed && retakeOpen && (
        <RetakeWarningModal
          open={retakeOpen}
          onClose={() => setRetakeOpen(false)}
          onConfirm={handleRetakeConfirmed}
          simulationTitle={sim.title}
          attempt={completed}
        />
      )}

      {isAssessed && (
        <NoAccessModal
          open={noAccessOpen}
          onClose={() => setNoAccessOpen(false)}
          simulationTitle={sim.title}
          discipline={sim.discipline}
        />
      )}

      {/* Assessment Pack modal — only rendered for assessed simulations with a resolved UUID */}
      {isAssessed && sim.simulation_uuid && (
        <AssessmentPackModal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          onActivated={handleActivated}
          simulationId={sim.simulation_uuid}
          simulationTitle={sim.title}
          returnTo={`/simulations/${sim.discipline}/${sim.slug}`}
        />
      )}
    </>
  );
}
