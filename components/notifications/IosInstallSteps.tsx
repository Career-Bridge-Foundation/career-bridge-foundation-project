import { Share, SquarePlus } from 'lucide-react'

// Spec 23 section 12.3: on iPhone and iPad, web push works only when the
// site is opened from the Home Screen (iOS 16.4 and later). The install name
// and colour come from the partner-aware app/manifest.ts.

export function IosInstallSteps() {
  return (
    <div className="text-sm text-slate-700">
      <p>On iPhone and iPad, notifications work once this site is on your Home Screen:</p>
      <ol className="mt-2 flex list-decimal flex-col gap-1.5 pl-5">
        <li>
          Tap <Share size={14} aria-label="Share" className="inline align-text-bottom" /> <strong>Share</strong> in Safari’s toolbar.
        </li>
        <li>
          Choose <SquarePlus size={14} aria-hidden="true" className="inline align-text-bottom" /> <strong>Add to Home Screen</strong>, then <strong>Add</strong>.
        </li>
        <li>Open it from your Home Screen and turn on notifications there.</li>
      </ol>
      <p className="mt-2 text-xs text-slate-500">Needs iOS 16.4 or later.</p>
    </div>
  )
}
