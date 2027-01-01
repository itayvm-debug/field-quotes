export type PreparedShare = {
  file: File
  title: string
  text: string
}

export type ShareResult =
  | { status: 'shared' }
  | { status: 'cancelled' }
  | { status: 'no-support' }
  | { status: 'error'; message: string }

// The two documents a quote can produce. The work scope goes to site supervisors, so
// its link, filename and share text never mention a quote.
export type QuoteDocument = 'quote' | 'work-scope'

export const documentApiUrl = (quoteId: string, doc: QuoteDocument = 'quote') =>
  `/api/quotes/${quoteId}/${doc === 'work-scope' ? 'work-scope' : 'pdf'}`

// Hebrew on purpose — the file is forwarded to site supervisors.
// Format: תכולת עבודה - {client} - {number}.pdf
export function buildWorkScopeFilename(number: string | null | undefined, clientName?: string | null): string {
  const part = (text: string | null | undefined) =>
    (text ?? '')
      .replace(/[/\\:*?"<>|\u0000-\u001f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60)
      .trim()
  return `${['תכולת עבודה', part(clientName), part(number)].filter(Boolean).join(' - ')}.pdf`
}

// Headers are ASCII-only, so a Hebrew name goes in filename* (RFC 5987), with an
// ASCII fallback for clients that don't read it.
export function inlineDisposition(filename: string, asciiFallback: string): string {
  const encoded = encodeURIComponent(filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  return `inline; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`
}

// Single source of truth for PDF filenames — used by the API route (Content-Disposition),
// share helper (File object), and download helper.
// Format: natan-valdman-price-quote-{quoteNumber}-ver{nn}.pdf
export function buildQuotePdfFilename(
  quoteNumber: string | null | undefined,
  revisionNumber?: number | null,
): string {
  const num = quoteNumber ? quoteNumber.replace(/[/\\:*?"<>|]/g, '').trim().slice(0, 60) : ''
  const ver = `ver${String(revisionNumber ?? 0).padStart(2, '0')}`
  return num
    ? `natan-valdman-price-quote-${num}-${ver}.pdf`
    : `natan-valdman-price-quote-${ver}.pdf`
}

// Step 1 — fetch PDF and build File. Call this when user first taps the share button.
// Does NOT call navigator.share — safe to await before user activation expires.
export async function prepareQuotePdfFile(
  quoteId: string,
  quoteNumber: string | null | undefined,
  clientName: string | null | undefined,
  companyName: string,
  revisionNumber?: number | null,
  doc: QuoteDocument = 'quote',
): Promise<PreparedShare> {
  const res = await fetch(documentApiUrl(quoteId, doc))
  if (!res.ok) throw new Error(`HTTP ${res.status}`)

  // arrayBuffer guarantees raw bytes; res.blob() may return empty MIME type on some browsers/iOS.
  const arrayBuffer = await res.arrayBuffer()

  // Validate that the response is actually a PDF (not an HTML error page or empty body).
  const magic = new TextDecoder().decode(arrayBuffer.slice(0, 4))
  if (magic !== '%PDF') {
    console.error('[shareQuotePdf] not a PDF — magic bytes:', JSON.stringify(magic), 'status:', res.status, 'content-type:', res.headers.get('content-type'))
    throw new Error('Response is not a valid PDF')
  }

  const pdfBlob = new Blob([arrayBuffer], { type: 'application/pdf' })
  const filename = doc === 'work-scope'
    ? buildWorkScopeFilename(quoteNumber, clientName)
    : buildQuotePdfFilename(quoteNumber, revisionNumber)
  const file = new File([pdfBlob], filename, { type: 'application/pdf' })

  // Diagnostics — intentionally not gated by NODE_ENV so they appear in production Safari console.
  console.log('[shareQuotePdf]', {
    responseStatus: res.status,
    responseContentType: res.headers.get('content-type'),
    blobType: pdfBlob.type,
    blobSize: pdfBlob.size,
    fileName: filename,
    fileType: file.type,
    fileSize: file.size,
  })

  if (doc === 'work-scope') {
    return {
      file,
      title: 'תכולת עבודה',
      text: clientName ? `מצורפת תכולת עבודה — ${clientName}` : 'מצורפת תכולת עבודה',
    }
  }

  const title = 'הצעת מחיר'
  const textLines: string[] = []
  if (clientName) textLines.push(`לכבוד: ${clientName}`)
  textLines.push(companyName ? `מצורפת הצעת מחיר מטעם ${companyName}` : 'מצורפת הצעת מחיר')
  const text = textLines.join('\n')
  return { file, title, text }
}

// Step 2 — call navigator.share() immediately. Must be invoked synchronously
// inside a click handler with no awaits before it, so user activation is preserved.
export function sharePreparedFile(prepared: PreparedShare): Promise<ShareResult> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return Promise.resolve({ status: 'no-support' })
  }
  if (typeof navigator.canShare === 'function' && !navigator.canShare({ files: [prepared.file] })) {
    return Promise.resolve({ status: 'no-support' })
  }
  return navigator
    .share({ title: prepared.title, text: prepared.text, files: [prepared.file] })
    .then((): ShareResult => ({ status: 'shared' }))
    .catch((err): ShareResult => {
      if (err instanceof Error && err.name === 'AbortError') return { status: 'cancelled' }
      console.error('[sharePreparedFile]', err)
      return { status: 'error', message: err instanceof Error ? err.message : String(err) }
    })
}

// Download via direct API URL — never creates blob: URLs
export function triggerApiDownload(quoteId: string, quoteNumber?: string | null, revisionNumber?: number | null): void {
  const a = document.createElement('a')
  a.href = `/api/quotes/${quoteId}/pdf`
  a.download = buildQuotePdfFilename(quoteNumber, revisionNumber)
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}
