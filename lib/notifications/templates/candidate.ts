import { absoluteUrl } from '../brand'
import type { EmailCtx, EmailRender, InAppContent, InAppCtx } from './types'

// Spec 23 section 7.1, Slice 2: the candidate lifecycle.
//
// Copy rules (decision 13): UK English, no em dashes, evaluation described as
// structured evaluation against human-designed and human-reviewed rubrics,
// no outcome guarantees. Scores and verdicts stay out of subjects and
// previews (they show on lock screens and in shared inboxes); the person
// reads them on the results page.
//
// Payloads hold only what's needed to re-render (13.2): titles and app
// paths, never results, transcripts or feedback text.

const SERVICE = (brand: string) =>
  `You received this because you have an account with ${brand}. This is a service message about your account.`
const RESULTS_REASON = (brand: string) =>
  `You received this because you take simulations with ${brand}. You can switch these emails off in your notification settings.`

// ── account.welcome ──────────────────────────────────────────

export type WelcomePayload = { firstName?: string | null }

export function welcomeEmail(p: WelcomePayload, { brand }: EmailCtx): EmailRender {
  const url = absoluteUrl(brand.appUrl, '/simulations')
  return {
    kind: 'layout',
    reason: SERVICE(brand.name),
    content: {
      subject: `Welcome to ${brand.name}`,
      preheader: 'Choose a simulation and start building your portfolio.',
      heading: p.firstName ? `Welcome, ${p.firstName}` : `Welcome to ${brand.name}`,
      blocks: [
        {
          kind: 'p',
          text: 'Each simulation puts you in a realistic workplace scenario. Your work is assessed through structured evaluation against rubrics designed and reviewed by people, and strong results earn a credential you can share.',
        },
        { kind: 'p', text: 'Your notifications inbox keeps a record of your results, credentials and anything that needs your attention.' },
      ],
      cta: { label: 'Browse simulations', url },
    },
  }
}

export function welcomeInApp(_p: WelcomePayload, { brandName }: InAppCtx): InAppContent {
  return { title: `Welcome to ${brandName}`, body: 'Choose a simulation to get started.', actionUrl: '/simulations' }
}

// ── payments.credits_added ───────────────────────────────────

export type CreditsAddedPayload = {
  credits: number
  source: 'sponsor_code' | 'purchase' | 'partner'
}

const creditsWord = (n: number) => `${n} simulation credit${n === 1 ? '' : 's'}`
const creditsSource = (p: CreditsAddedPayload, brand: string) =>
  p.source === 'purchase' ? 'from your purchase' : p.source === 'sponsor_code' ? 'from your sponsor code' : `from ${brand}`

export function creditsAddedEmail(p: CreditsAddedPayload, { brand }: EmailCtx): EmailRender {
  const url = absoluteUrl(brand.appUrl, '/simulations')
  return {
    kind: 'layout',
    reason: SERVICE(brand.name),
    content: {
      subject: `${creditsWord(p.credits)} added to your account`,
      preheader: 'Use them to start a simulation.',
      heading: `${creditsWord(p.credits)} added`,
      blocks: [
        { kind: 'p', text: `We've added ${creditsWord(p.credits)} ${creditsSource(p, brand.name)}. Each credit starts one simulation.` },
      ],
      cta: { label: 'Start a simulation', url },
    },
  }
}

export function creditsAddedInApp(p: CreditsAddedPayload, { brandName }: InAppCtx): InAppContent {
  return {
    title: `${creditsWord(p.credits)} added to your account`,
    body: `Added ${creditsSource(p, brandName)}. Each credit starts one simulation.`,
    actionUrl: '/simulations',
  }
}

// ── payments.purchase_completed / purchase_failed ────────────

export type PurchasePayload = {
  packLabel: string
  credits: number
  /** Formatted, e.g. "£12.00". */
  amount?: string | null
}

export function purchaseCompletedEmail(p: PurchasePayload, { brand }: EmailCtx): EmailRender {
  const url = absoluteUrl(brand.appUrl, '/simulations')
  return {
    kind: 'layout',
    reason: `You received this because you made a purchase with ${brand.name}. Keep it for your records.`,
    content: {
      subject: 'Your purchase is complete',
      preheader: `${creditsWord(p.credits)} are ready to use.`,
      heading: 'Thank you, your purchase is complete',
      blocks: [
        {
          kind: 'details',
          rows: [
            { label: 'Pack', value: p.packLabel },
            { label: 'Credits', value: String(p.credits) },
            ...(p.amount ? [{ label: 'Amount', value: p.amount }] : []),
          ],
        },
      ],
      cta: { label: 'Start a simulation', url },
    },
  }
}

export function purchaseCompletedInApp(p: PurchasePayload): InAppContent {
  return { title: 'Your purchase is complete', body: `${creditsWord(p.credits)} are ready to use.`, actionUrl: '/simulations' }
}

export function purchaseFailedEmail(p: PurchasePayload, { brand }: EmailCtx): EmailRender {
  const url = absoluteUrl(brand.appUrl, '/simulations')
  return {
    kind: 'layout',
    reason: `You received this because you started a purchase with ${brand.name}.`,
    content: {
      subject: "Your payment didn't go through",
      preheader: 'No credits were added. You can try again.',
      heading: "Your payment didn't go through",
      blocks: [
        { kind: 'p', text: `Your bank declined or reversed the payment for ${p.packLabel}, so no credits were added.` },
        { kind: 'p', text: 'You can try again with another payment method.' },
      ],
      cta: { label: 'Try again', url },
    },
  }
}

export function purchaseFailedInApp(p: PurchasePayload): InAppContent {
  return {
    title: "Your payment didn't go through",
    body: `No credits were added for ${p.packLabel}. You can try again.`,
    actionUrl: '/simulations',
    severity: 'warning',
  }
}

// ── access.discipline_removed ────────────────────────────────

export type DisciplineRemovedPayload = {
  disciplines: string[]
  /** True if the candidate had a simulation in progress in one of them. */
  hadInProgress?: boolean
}

const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)

export function disciplineRemovedEmail(p: DisciplineRemovedPayload, { brand }: EmailCtx): EmailRender {
  const url = absoluteUrl(brand.appUrl, '/simulations')
  return {
    kind: 'layout',
    reason: SERVICE(brand.name),
    content: {
      subject: `Your access to ${list(p.disciplines)} has ended`,
      preheader: 'Results and credentials you already earned are kept.',
      heading: `Your access to ${list(p.disciplines)} has ended`,
      blocks: [
        { kind: 'p', text: `${brand.name} no longer offers ${list(p.disciplines)} through your programme, so you can't start new simulations in ${p.disciplines.length > 1 ? 'these disciplines' : 'this discipline'}.` },
        ...(p.hadInProgress
          ? [{ kind: 'p' as const, text: "A simulation you had in progress can't be submitted now." }]
          : []),
        { kind: 'p', text: 'Results, credentials and portfolio evidence you have already earned are kept.' },
        { kind: 'note', text: `Questions? Reply to this email to contact ${brand.name}.` },
      ],
      cta: { label: 'See what you can take', url },
    },
  }
}

export function disciplineRemovedInApp(p: DisciplineRemovedPayload): InAppContent {
  return {
    title: `Your access to ${list(p.disciplines)} has ended`,
    body: 'Results and credentials you already earned are kept.',
    actionUrl: '/simulations',
    severity: 'warning',
  }
}

// ── simulation.submitted ─────────────────────────────────────

export type SimulationPayload = {
  simulationTitle: string
  /** App path of the results page for this attempt. */
  resultsPath: string
}

export function submittedInApp(p: SimulationPayload): InAppContent {
  return {
    title: `We've received your ${p.simulationTitle} submission`,
    body: 'Evaluation usually takes a few minutes. We will let you know when your results are ready.',
    actionUrl: p.resultsPath,
  }
}

// ── evaluation.completed / failed ────────────────────────────

export function evaluationCompletedEmail(p: SimulationPayload, { brand }: EmailCtx): EmailRender {
  const url = absoluteUrl(brand.appUrl, p.resultsPath)
  return {
    kind: 'layout',
    reason: RESULTS_REASON(brand.name),
    content: {
      subject: `Your ${p.simulationTitle} results are ready`,
      preheader: 'See your feedback for each task.',
      heading: 'Your results are ready',
      blocks: [
        {
          kind: 'p',
          text: `Your ${p.simulationTitle} submission has been through structured evaluation against rubrics designed and reviewed by people. Your results page has feedback on each task.`,
        },
        { kind: 'link', label: 'Or paste this link into your browser:', url },
      ],
      cta: { label: 'View your results', url },
    },
  }
}

export function evaluationCompletedInApp(p: SimulationPayload): InAppContent {
  return { title: `Your ${p.simulationTitle} results are ready`, body: 'See your feedback for each task.', actionUrl: p.resultsPath }
}

export type EvaluationFailedPayload = { simulationTitle: string; simulationPath: string }

export function evaluationFailedEmail(p: EvaluationFailedPayload, { brand }: EmailCtx): EmailRender {
  const url = absoluteUrl(brand.appUrl, p.simulationPath)
  return {
    kind: 'layout',
    reason: RESULTS_REASON(brand.name),
    content: {
      subject: `We couldn't evaluate your ${p.simulationTitle} submission`,
      preheader: 'Your answers are saved. Please submit again.',
      heading: "We couldn't evaluate your submission",
      blocks: [
        { kind: 'p', text: `Something went wrong while we evaluated your ${p.simulationTitle} submission. Your answers are saved.` },
        { kind: 'p', text: 'Open the simulation and submit again. If it keeps happening, reply to this email.' },
      ],
      cta: { label: 'Back to the simulation', url },
    },
  }
}

export function evaluationFailedInApp(p: EvaluationFailedPayload): InAppContent {
  return {
    title: `We couldn't evaluate your ${p.simulationTitle} submission`,
    body: 'Your answers are saved. Please submit again.',
    actionUrl: p.simulationPath,
    severity: 'warning',
  }
}

// ── credential.issued / replaced / revoked ───────────────────

export type CredentialPayload = {
  simulationTitle: string
  credentialUrl: string
  resultsPath: string
}

export function credentialIssuedEmail(p: CredentialPayload, { brand }: EmailCtx): EmailRender {
  return {
    kind: 'layout',
    reason: RESULTS_REASON(brand.name),
    content: {
      subject: `Your ${p.simulationTitle} credential is ready`,
      preheader: 'Add it to LinkedIn or share the link.',
      heading: 'Your credential is ready',
      blocks: [
        { kind: 'p', text: `Congratulations on your ${p.simulationTitle} credential. It links to the evidence behind it, so anyone you share it with can see what you did.` },
        { kind: 'p', text: 'Add it to your LinkedIn profile, your CV or job applications.' },
        { kind: 'link', label: 'Your credential:', url: p.credentialUrl },
      ],
      cta: { label: 'View and share your credential', url: p.credentialUrl },
    },
  }
}

export function credentialIssuedInApp(p: CredentialPayload): InAppContent {
  return { title: `Your ${p.simulationTitle} credential is ready`, body: 'Add it to LinkedIn or share the link.', actionUrl: p.resultsPath }
}

export function credentialReplacedEmail(p: CredentialPayload, { brand }: EmailCtx): EmailRender {
  return {
    kind: 'layout',
    reason: RESULTS_REASON(brand.name),
    content: {
      subject: `Your ${p.simulationTitle} credential has been replaced`,
      preheader: 'Your earlier link no longer works. Here is the new one.',
      heading: 'Your credential has been replaced',
      blocks: [
        { kind: 'p', text: `Your latest ${p.simulationTitle} attempt has replaced your earlier one, so you have a new credential.` },
        {
          kind: 'p',
          text: 'The link to your earlier credential no longer works. If you shared it on LinkedIn, a CV or an application, update it with the new link below.',
        },
        { kind: 'link', label: 'Your new credential:', url: p.credentialUrl },
      ],
      cta: { label: 'View your new credential', url: p.credentialUrl },
    },
  }
}

export function credentialReplacedInApp(p: CredentialPayload): InAppContent {
  return {
    title: `Your ${p.simulationTitle} credential has been replaced`,
    body: 'Your earlier link no longer works. Update anywhere you shared it.',
    actionUrl: p.resultsPath,
  }
}

export type CredentialRevokedPayload = {
  simulationTitle: string
  resultsPath: string
  reason: 'retake' | 'admin'
}

export function credentialRevokedEmail(p: CredentialRevokedPayload, { brand }: EmailCtx): EmailRender {
  const url = absoluteUrl(brand.appUrl, p.resultsPath)
  return {
    kind: 'layout',
    reason: RESULTS_REASON(brand.name),
    content: {
      subject: `Your ${p.simulationTitle} credential is no longer active`,
      preheader: 'The link to it no longer works.',
      heading: 'Your credential is no longer active',
      blocks: [
        {
          kind: 'p',
          text:
            p.reason === 'retake'
              ? `Your latest ${p.simulationTitle} attempt replaces your earlier one, and the latest attempt didn't earn a credential. Your earlier credential has been withdrawn.`
              : `Your ${p.simulationTitle} credential has been withdrawn.`,
        },
        { kind: 'p', text: 'The link to it no longer works. If you shared it, please remove it.' },
        ...(p.reason === 'retake'
          ? [{ kind: 'p' as const, text: 'Your results page explains what to work on, and you can take the simulation again.' }]
          : [{ kind: 'note' as const, text: `Questions? Reply to this email to contact ${brand.name}.` }]),
      ],
      cta: { label: 'View your results', url },
    },
  }
}

export function credentialRevokedInApp(p: CredentialRevokedPayload): InAppContent {
  return {
    title: `Your ${p.simulationTitle} credential is no longer active`,
    body: 'The link to it no longer works. If you shared it, please remove it.',
    actionUrl: p.resultsPath,
    severity: 'warning',
  }
}

// ── debrief.ready / cv_scripts.ready / practice.feedback_ready ─

export function debriefReadyEmail(p: SimulationPayload, { brand }: EmailCtx): EmailRender {
  const url = absoluteUrl(brand.appUrl, p.resultsPath)
  return {
    kind: 'layout',
    reason: RESULTS_REASON(brand.name),
    content: {
      subject: `Your ${p.simulationTitle} debrief summary is ready`,
      preheader: 'Review it and choose whether to add it to your portfolio.',
      heading: 'Your debrief summary is ready',
      blocks: [
        { kind: 'p', text: 'We have written up your debrief conversation. Review the summary and choose whether to add it to your portfolio.' },
      ],
      cta: { label: 'Review your debrief', url },
    },
  }
}

export function debriefReadyInApp(p: SimulationPayload): InAppContent {
  return {
    title: `Your ${p.simulationTitle} debrief summary is ready`,
    body: 'Review it and choose whether to add it to your portfolio.',
    actionUrl: p.resultsPath,
  }
}

export type CvScriptsPayload = { simulationTitle: string }

export function cvScriptsReadyInApp(p: CvScriptsPayload): InAppContent {
  return {
    title: 'New CV and LinkedIn wording is ready',
    body: `Ready-to-use lines based on your ${p.simulationTitle} work.`,
    actionUrl: '/portfolio/edit',
  }
}

export type PracticePayload = { scenarioTitle: string; runPath: string }

export function practiceFeedbackInApp(p: PracticePayload): InAppContent {
  return { title: `Feedback on your ${p.scenarioTitle} practice is ready`, actionUrl: p.runPath }
}
