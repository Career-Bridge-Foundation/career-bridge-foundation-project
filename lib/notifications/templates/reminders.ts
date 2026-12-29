import { absoluteUrl } from '../brand'
import type { EmailCtx, EmailRender, InAppContent } from './types'

// Spec 23 section 7.1, Slice 3: reminders (category `reminders`). Service
// messages about a service already in use (section 13.3.2), with opt-out.
// Gentle, no pressure, no deadlines that don't exist. UK English, no em dashes.

const REASON = (brand: string) =>
  `You received this because you have an account with ${brand}. You can switch reminders off in your notification settings.`

const creditsWord = (n: number) => `${n} credit${n === 1 ? '' : 's'}`

// ── reminders.credits_unused ─────────────────────────────────

export type CreditsUnusedPayload = {
  credits: number
  /** 1 = first reminder, 2 = last one. */
  step: 1 | 2
}

export function creditsUnusedInApp(p: CreditsUnusedPayload): InAppContent {
  return {
    title: `You have ${creditsWord(p.credits)} ready to use`,
    body: 'Each credit starts one simulation. Pick one when you are ready.',
    actionUrl: '/simulations',
  }
}

export function creditsUnusedEmail(p: CreditsUnusedPayload, { brand }: EmailCtx): EmailRender {
  const url = absoluteUrl(brand.appUrl, '/simulations')
  return {
    kind: 'layout',
    reason: REASON(brand.name),
    content: {
      subject: `You have ${creditsWord(p.credits)} ready to use`,
      preheader: 'Each credit starts one simulation.',
      heading: `You have ${creditsWord(p.credits)} ready to use`,
      blocks: [
        {
          kind: 'p',
          text: `Each credit starts one simulation: a realistic piece of work you complete in your own time and can add to your portfolio as evidence.`,
        },
        ...(p.step === 2
          ? [{ kind: 'note' as const, text: 'This is the last reminder we will send about these credits.' }]
          : []),
      ],
      cta: { label: 'Choose a simulation', url },
    },
  }
}

// ── reminders.simulation_stalled ─────────────────────────────

export type SimulationStalledPayload = {
  simulationTitle: string
  simulationPath: string
  step: 1 | 2
}

export function simulationStalledInApp(p: SimulationStalledPayload): InAppContent {
  return {
    title: `Pick up ${p.simulationTitle} where you left off`,
    body: 'Your work so far is saved.',
    actionUrl: p.simulationPath,
  }
}

export function simulationStalledEmail(p: SimulationStalledPayload, { brand }: EmailCtx): EmailRender {
  const url = absoluteUrl(brand.appUrl, p.simulationPath)
  return {
    kind: 'layout',
    reason: REASON(brand.name),
    content: {
      subject: `Pick up ${p.simulationTitle} where you left off`,
      preheader: 'Your work so far is saved.',
      heading: `Pick up ${p.simulationTitle} where you left off`,
      blocks: [
        { kind: 'p', text: `You started ${p.simulationTitle} but haven't finished it yet. Your work so far is saved, so you can carry on from where you stopped.` },
        ...(p.step === 2
          ? [{ kind: 'note' as const, text: 'This is the last reminder we will send about this simulation.' }]
          : []),
      ],
      cta: { label: 'Carry on', url },
    },
  }
}
