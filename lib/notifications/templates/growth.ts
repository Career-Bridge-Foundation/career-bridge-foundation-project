import type { InAppContent } from './types'

// Spec 23 Slice 6: portfolio.share_prompt. In-app only until age is captured
// (section 13.4 rule 2, decisions D3 and D4). Plain, no outcome claims: the
// portfolio shows the evidence, nothing more is promised.

export type SharePromptPayload = {
  trigger: 'first' | 'distinction' | 'third'
  /** App path of the portfolio (partner subdomains redirect it to the
   *  neutral host), or the settings page if the portfolio is private. */
  actionPath: string
  isPublic: boolean
}

const TITLE: Record<SharePromptPayload['trigger'], string> = {
  first: 'You’ve earned your first credential',
  distinction: 'A Distinction is worth sharing',
  third: 'You now have three credentials',
}

export function sharePromptInApp(p: SharePromptPayload): InAppContent {
  return {
    title: TITLE[p.trigger],
    body: p.isPublic
      ? 'Your portfolio shows the evidence behind your credentials. Add its link to your CV or LinkedIn profile.'
      : 'Your portfolio is private at the moment. Make it public in your settings if you’d like to add its link to your CV or LinkedIn profile.',
    actionUrl: p.actionPath,
    severity: 'info',
  }
}
