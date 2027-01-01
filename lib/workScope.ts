// Work-scope document ("תכולת עבודה") — what the site supervisor needs in order to
// carry out the job, built from a quote. It is its own document, so nothing in it
// may hint at pricing: price fields are never copied, and free text (where prices
// and price-list codes are sometimes typed by hand) is cleaned here.
import { parseNotes } from '@/lib/notesFormat'

const Q = `["'״”“׳’]{1,2}`           // any way people type gershayim
const NOT_LETTER_BEFORE = '(?<![א-ת])'
const NOT_LETTER_AFTER = '(?![א-ת])'
const CURRENCY = `(?:₪|${NOT_LETTER_BEFORE}ש${Q}ח${NOT_LETTER_AFTER}|${NOT_LETTER_BEFORE}שקל(?:ים)?${NOT_LETTER_AFTER}|\\bNIS\\b|\\bILS\\b)`
const CODE = '\\d{2}\\.\\d{3}\\.\\d{4}(?:-\\d{2,4})?'   // Dekel price-list item code

// Text that still matches this after the rewording below is dropped.
// Word boundaries matter: "עלות" is inside "תעלות", "שקל" is inside "משקל".
const PRICE_RE = new RegExp(
  [
    CURRENCY,
    CODE,
    'מחיר', 'תמחר', 'תמחור', 'תומחר',
    'תשלום', 'תשלומ', 'ישולמ', 'ישולם', 'תמורה', 'תמורת',
    'פאושל', 'תקציב', 'אומדן', 'מדד תשומות',
    `${NOT_LETTER_BEFORE}[הוכש]{0,2}עלו(?:ת|יות)${NOT_LETTER_AFTER}`,
    `${NOT_LETTER_BEFORE}[הוב]{0,2}מע${Q}מ${NOT_LETTER_AFTER}`,
    'הנח(?:ה|ת)[^.\\n]{0,15}\\d+(?:\\.\\d+)?\\s*%',
    'סעיף[^.\\n]*דקל',
  ].join('|'),
)

/** True when the text mentions prices, payment or price-list references. */
export const mentionsPricing = (text: string) => PRICE_RE.test(text)

// Quote wording that carries real scope information → the same fact, worded for a work document
const REWORDS: [RegExp, string][] = [
  [/^(\s*)הצעת מחיר ל(?=[א-ת])/, '$1'],
  [/הצעת המחיר/g, 'העבודה'],
  [/(?:המחיר|מחיר הצוות)\s+(?:אינו|לא)\s+כולל/g, 'העבודה אינה כוללת'],
  [/(?:המחיר|מחיר הצוות)\s+כולל/g, 'העבודה כוללת'],
  [/המחיר\s+(?:הוא |הינו )?עבור/g, 'עבור'],
  [/(כלול(?:ים|ה|ות)?) במחיר/g, '$1 בעבודה'],
  [/מחיר (?=חומר)/g, ''],
  [/\s+ו[יתנ]תומחר[וה]?\s+בנפרד/g, ''],
  [/(?<![א-ת])([ולבמשכה]{0,3})הצעה(?![א-ת])/g, '$1עבודה'],
]

const CODE_REF_RE = new RegExp(
  `\\s*[-–—,]?\\s*(?:(?:על פי|ע${Q}פ|לפי|מתוך)\\s+)?(?:סעיף\\s+)?(?:[בהמ]?מחירון\\s+)?(?:דקל\\s+)?${CODE}(?:\\s*[+,]\\s*${CODE})*\\s*:?`,
  'g',
)
const BASE_PRICE_RE = new RegExp(
  `\\s*[,]?\\s*ב?מחיר יסוד[^,\\n]*?\\d[\\d,.]*\\s*${CURRENCY}(?:\\s*/\\s*[א-ת]+(?:${Q}[א-ת])?)?`,
  'g',
)

function cleanLineBody(body: string): string {
  let t = body
  for (const [re, to] of REWORDS) t = t.replace(re, to)
  t = t.replace(/\s*\([^()\n]*\)/g, (group) => (PRICE_RE.test(group) ? '' : group))
  t = t.replace(CODE_REF_RE, ' ').replace(BASE_PRICE_RE, '')
  t = t
    .split(/(?<=[.!?;])\s+/)
    .filter((sentence) => !PRICE_RE.test(sentence))
    .join(' ')
  // Removing a sentence can leave half of a **bold** pair behind
  if ((t.match(/\*\*/g) ?? []).length % 2) t = t.replace(/\*\*/g, '')
  t = t.replace(/[ \t]{2,}/g, ' ').replace(/\s+([,.;:])/g, '$1').trim()
  return /[\p{L}\d]/u.test(t) ? t : ''
}

/**
 * Removes pricing from free text. Lines left empty disappear, and numbered lists are
 * renumbered — a gap in the numbering would show that something was taken out.
 */
export function cleanScopeText(text: string | null | undefined): string {
  if (!text?.trim()) return ''
  const out: string[] = []
  let dropped = 0
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) { out.push(''); continue }
    const numbered = line.match(/^\s*(\d{1,2})([.)])\s+(.*)$/)
    if (numbered && Number(numbered[1]) === 1) dropped = 0
    const body = cleanLineBody(numbered ? numbered[3] : line)
    if (!body) {
      if (numbered) dropped++
      continue
    }
    out.push(numbered ? `${Number(numbered[1]) - dropped}${numbered[2]} ${body}` : body)
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

export interface WorkScopeItem {
  item_number: number
  description: string
  unit: string
  quantity: number
  /** Same JSON paragraph format as quote_items.notes, or '' */
  notes: string
  is_optional: boolean
}

export interface WorkScope {
  number: string | null
  client_name: string
  client_address: string
  client_contact: string
  project_description: string
  remarks: string
  image_caption: string
  items: WorkScopeItem[]
}

export interface ScopeChange { where: string; before: string; after: string }

interface SourceQuote {
  quote_number: string | null
  client_name: string | null
  client_address: string | null
  client_contact: string | null
  project_description: string | null
  exclusions: string | null
  project_image_caption?: string | null
  quote_items?: {
    item_number: number
    description: string | null
    unit: string | null
    quantity: number | string
    notes: string | null
    is_optional?: boolean | null
  }[] | null
}

/**
 * Builds the work scope from a quote row. Only the fields listed here are copied —
 * prices, totals, discounts, VAT, payment terms and validity never reach the document.
 * `changes` lists the texts that were altered, for the on-screen review.
 */
export function buildWorkScope(quote: SourceQuote): { scope: WorkScope; changes: ScopeChange[] } {
  const changes: ScopeChange[] = []
  const clean = (where: string, text: string | null | undefined) => {
    const before = (text ?? '').trim()
    const after = cleanScopeText(before)
    if (after.replace(/\s+/g, ' ') !== before.replace(/\s+/g, ' ')) changes.push({ where, before, after })
    return after
  }

  const items = [...(quote.quote_items ?? [])]
    .sort((a, b) => a.item_number - b.item_number)
    .map((item): WorkScopeItem => {
      const label = `סעיף ${item.item_number}`
      const notes = parseNotes(item.notes)
        .filter((p) => p.text.trim())
        .map((p) => ({ bold: p.bold, text: clean(`${label} — הערה`, p.text) }))
        .filter((p) => p.text)
      return {
        item_number: item.item_number,
        description: clean(label, item.description),
        unit: cleanScopeText(item.unit),
        quantity: Number(item.quantity),
        notes: notes.length ? JSON.stringify(notes) : '',
        is_optional: item.is_optional ?? false,
      }
    })

  return {
    scope: {
      number: quote.quote_number,
      client_name: quote.client_name ?? '',
      client_address: quote.client_address ?? '',
      client_contact: quote.client_contact ?? '',
      project_description: clean('תיאור הפרויקט', quote.project_description),
      remarks: clean('הערות והחרגות', quote.exclusions),
      image_caption: clean('כיתוב תמונה', quote.project_image_caption),
      items,
    },
    changes,
  }
}
