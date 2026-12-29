import type { Brand } from '../brand'

// Spec 23 section 9.1: one shared base layout for every notification email.
// Plain string templates, no framework. Each email gets an HTML and a plain
// text part. Copy rules (decision 13): UK English, no em dashes.

export function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  )
}

export type EmailBlock =
  | { kind: 'p'; text: string }
  /** Label/value rows, e.g. document, version, accepted at. */
  | { kind: 'details'; rows: { label: string; value: string }[] }
  /** Small grey text, e.g. "This invitation expires in 7 days." */
  | { kind: 'note'; text: string }
  /** Show a URL in full for people whose client hides buttons. */
  | { kind: 'link'; label: string; url: string }
  /** A list of linked items, e.g. the entries of a digest. */
  | { kind: 'items'; items: { label?: string; title: string; body?: string; url?: string }[] }

export type EmailContent = {
  subject: string
  preheader: string
  heading: string
  blocks: EmailBlock[]
  cta?: { label: string; url: string }
}

export type LayoutFooter = {
  /** "Why you received this" line. */
  reason: string
  /** One-click unsubscribe page for this category (non-mandatory only). */
  unsubscribeUrl?: string
  /** Preference centre link. */
  manageUrl?: string
  categoryLabel?: string
}

const FONT = "Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
const LEGAL_FOOTER = 'Evidentize, delivered on behalf of your programme.'

function renderBlock(b: EmailBlock, accent: string): string {
  switch (b.kind) {
    case 'p':
      return `<p style="margin:0 0 16px;color:#374151;font-size:15px;line-height:1.6;">${escapeHtml(b.text)}</p>`
    case 'note':
      return `<p style="margin:0 0 16px;color:#6b7280;font-size:13px;line-height:1.5;">${escapeHtml(b.text)}</p>`
    case 'link':
      return `<p style="margin:0 0 16px;color:#6b7280;font-size:13px;line-height:1.5;">${escapeHtml(b.label)}<br><a href="${escapeHtml(b.url)}" style="color:${accent};word-break:break-all;">${escapeHtml(b.url)}</a></p>`
    case 'details':
      return `<table role="presentation" style="margin:0 0 16px;border-collapse:collapse;">${b.rows
        .map(
          (r) =>
            `<tr><td style="padding:4px 16px 4px 0;color:#6b7280;font-size:13px;vertical-align:top;">${escapeHtml(r.label)}</td><td style="padding:4px 0;color:#111827;font-size:13px;font-weight:600;">${escapeHtml(r.value)}</td></tr>`,
        )
        .join('')}</table>`
    case 'items':
      return `<table role="presentation" width="100%" style="margin:0 0 16px;border-collapse:collapse;">${b.items
        .map((it) => {
          const title = it.url
            ? `<a href="${escapeHtml(it.url)}" style="color:#111827;text-decoration:underline;font-weight:600;">${escapeHtml(it.title)}</a>`
            : `<span style="color:#111827;font-weight:600;">${escapeHtml(it.title)}</span>`
          return `<tr><td style="padding:12px 0;border-top:1px solid #e5e7eb;font-size:14px;line-height:1.5;">${
            it.label ? `<div style="color:${accent};font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;margin-bottom:2px;">${escapeHtml(it.label)}</div>` : ''
          }${title}${it.body ? `<div style="color:#4b5563;margin-top:2px;">${escapeHtml(it.body)}</div>` : ''}</td></tr>`
        })
        .join('')}</table>`
  }
}

function blockText(b: EmailBlock): string {
  switch (b.kind) {
    case 'p':
    case 'note':
      return b.text
    case 'link':
      return `${b.label}\n${b.url}`
    case 'details':
      return b.rows.map((r) => `${r.label}: ${r.value}`).join('\n')
    case 'items':
      return b.items
        .map((it) => [`* ${it.label ? `${it.label}: ` : ''}${it.title}`, it.body, it.url].filter(Boolean).join('\n  '))
        .join('\n')
  }
}

export function renderEmailLayout(
  content: EmailContent,
  brand: Brand,
  footer: LayoutFooter,
): { subject: string; html: string; text: string } {
  const accent = escapeHtml(brand.accentColor)
  const name = escapeHtml(brand.name)
  const logo = brand.logoUrl
    ? `<img src="${escapeHtml(brand.logoUrl)}" alt="${name}" style="max-height:32px;max-width:200px;display:block;border:0;">`
    : `<span style="font-size:16px;font-weight:700;color:#111827;">${name}</span>`
  const cta = content.cta
    ? `<p style="margin:8px 0 24px;"><a href="${escapeHtml(content.cta.url)}" style="display:inline-block;background:${accent};color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;font-size:15px;font-weight:600;">${escapeHtml(content.cta.label)}</a></p>`
    : ''

  const footerLinks: string[] = []
  if (footer.manageUrl) footerLinks.push(`<a href="${escapeHtml(footer.manageUrl)}" style="color:#4b5563;">Manage email settings</a>`)
  if (footer.unsubscribeUrl) {
    const label = footer.categoryLabel
      ? `Unsubscribe from ${footer.categoryLabel.toLowerCase()} emails`
      : 'Unsubscribe'
    footerLinks.push(`<a href="${escapeHtml(footer.unsubscribeUrl)}" style="color:#4b5563;">${escapeHtml(label)}</a>`)
  }

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(content.subject)}</title></head>
<body style="margin:0;padding:0;background:#eef0f3;">
<span style="display:none!important;visibility:hidden;opacity:0;color:transparent;height:0;width:0;overflow:hidden;">${escapeHtml(content.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef0f3;padding:24px 12px;font-family:${FONT};">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;">
<tr><td style="padding:24px 32px;border-bottom:4px solid ${accent};">${logo}</td></tr>
<tr><td style="padding:32px;">
<h1 style="margin:0 0 18px;font-size:22px;line-height:1.3;color:#111827;font-weight:700;">${escapeHtml(content.heading)}</h1>
${content.blocks.map((b) => renderBlock(b, accent)).join('\n')}
${cta}
</td></tr>
<tr><td style="padding:20px 32px 28px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;line-height:1.6;color:#4b5563;">
<p style="margin:0 0 8px;">${escapeHtml(footer.reason)}</p>
${footerLinks.length ? `<p style="margin:0 0 8px;">${footerLinks.join(' &middot; ')}</p>` : ''}
<p style="margin:0;">${escapeHtml(LEGAL_FOOTER)}</p>
</td></tr>
</table>
</td></tr>
</table>
</body></html>`

  const textParts = [
    content.heading,
    '',
    ...content.blocks.map(blockText).flatMap((t) => [t, '']),
    ...(content.cta ? [`${content.cta.label}: ${content.cta.url}`, ''] : []),
    '---',
    footer.reason,
    ...(footer.manageUrl ? [`Manage email settings: ${footer.manageUrl}`] : []),
    ...(footer.unsubscribeUrl ? [`Unsubscribe: ${footer.unsubscribeUrl}`] : []),
    LEGAL_FOOTER,
  ]

  return { subject: content.subject, html, text: textParts.join('\n') }
}

/** Best-effort plain text from a full HTML email we don't build ourselves
 *  (the auth hook template). */
export function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href, label) => `${label.replace(/<[^>]+>/g, '').trim()} (${href})`)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|h[1-6]|div|tr|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&middot;/g, '·')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
