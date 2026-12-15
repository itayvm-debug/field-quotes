import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { renderToBuffer } from '@react-pdf/renderer'
import {
  QuotePDF, resetPdfFonts, fixRtlText, stripBidiControlChars,
  type PdfItem, type PdfQuote, type QuotePDFProps,
} from '@/lib/pdf/QuotePDF'

const RLI = '⁧', PDI = '⁩', LRM = '‎', RLM = '‏'
const BIDI_CONTROLS = /[‎‪-‮⁦-⁩]/

const logo = 'data:image/png;base64,' + fs.readFileSync(path.join(process.cwd(), 'public', 'company-logo.png')).toString('base64')

const company = {
  company_name: 'חברת בדיקה בע"מ', company_id_number: '000000000', address: 'אילת',
  phone: '08-0000000', email: 'test@example.com', footer_text: 'חברת בדיקה | 08-0000000',
}

const baseQuote: PdfQuote = {
  quote_number: '20112026-01', revision_number: 1, status: 'draft',
  client_name: 'לקוח בדיקה', client_address: 'מסוף רבין', client_contact: `בודק ${LRM}050-0000000`,
  project_description: `עבודות תשתית ${RLI}טקסט מודבק${PDI}`,
  quote_date: '2026-11-20', valid_until: '2027-01-19',
  payment_terms: `שוטף + 30 ${RLI}(הערה)${PDI}`,
  exclusions: 'ההצעה אינה כוללת עבודות שלא צוינו במפורש.\nההצעה כפופה לאישור המזמין.',
  vat_percentage: 18,
  price_adjustments: [
    { id: 'a', type: 'addition', name: 'תוספת אילת', valueType: 'percentage', percentage: 2.5 },
    { id: 'b', type: 'discount', name: 'הנחה', valueType: 'fixed', fixedAmount: 120.75 },
  ],
  pricing_mode: 'items', manual_total: null,
}

const item = (n: number, extra: Partial<PdfItem> = {}): PdfItem => ({
  item_number: n,
  description: `סעיף ${n}: ניסור ופירוק אספלט, חפירה תעלה 12 מטר אורך והנחת שרוולים 50+75 שרשורי`,
  unit: 'קומפלט', quantity: 1, unit_price: 1000 + n, notes: '', is_optional: false, images: [],
  ...extra,
})

const shortItems: PdfItem[] = [
  item(1, { description: `סעיף ${RLI}מודבק${PDI} עם **הדגשה**` }),
  item(2, { is_optional: true, notes: JSON.stringify([{ text: 'ללא חציבת יסוד עמוד', bold: false }]) }),
]
// Long enough for several pages, with notes on some items (the shape that crashed in production)
const longItems: PdfItem[] = Array.from({ length: 26 }, (_, i) =>
  item(i + 1, i % 4 === 0 ? { notes: JSON.stringify([{ text: 'הערה לסעיף עם פרטים נוספים לבדיקת גובה', bold: false }]) } : {}),
)

async function render(props: Partial<QuotePDFProps> & { items: PdfItem[] }): Promise<Buffer> {
  // Same order as the API route: fresh fonts right before rendering
  resetPdfFonts()
  const el = React.createElement(QuotePDF, {
    quote: baseQuote, company, logoUrl: logo,
    creator: { full_name: 'בודק מערכת', job_title: '', signature_url: null },
    ...props,
  })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return renderToBuffer(el as any)
}

// Solid-colour RGB PNG of any size, as a data URL (stands in for a project photo)
function pngDataUrl(width: number, height: number): string {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body) >>> 0)
    return Buffer.concat([len, body, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x88)])
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ])
  return 'data:image/png;base64,' + png.toString('base64')
}

// Renders and also returns the layout the optimizer chose (from its dev diagnostics)
async function renderWithLayout(props: Partial<QuotePDFProps> & { items: PdfItem[] }) {
  const logged: unknown[][] = []
  // Diagnostics are skipped when NODE_ENV=production (as in the Vercel build)
  vi.stubEnv('NODE_ENV', 'test')
  const spy = vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => { logged.push(args) })
  try {
    const pdf = await render(props)
    const entry = logged.find((a) => a[0] === '[pdf-layout-candidates]')?.[1] as
      | { selected: string; candidates: { name: string; pageCount: number }[] }
      | undefined
    if (!entry) throw new Error('layout diagnostics not logged')
    const chosen = entry.candidates.find((c) => c.name === entry.selected)!
    return { pdf, selected: entry.selected, plannedPages: chosen.pageCount }
  } finally {
    spy.mockRestore()
    vi.unstubAllEnvs()
  }
}

// Real quote 14122026-01: six long Dekel-priced items. Page 1 had room for all of
// them, but item 6 was pushed alone onto page 2 together with the totals.
const dekelItems: PdfItem[] = [
  'העתקת מגוף קיים - תוספת עבור התקנת מגוף/שסתום קוטר "4 על קו קיים, לרבות ניתוק וניקוז הקו הקיים ופירוק מגוף/שסתום ישן במידה ונדרש (דקל 57.021.0604)',
  'חפירה בעבודת ידיים לגילוי מתקנים תת-קרקעיים (דקל 01.020.3050)\nחפירה משני צידי הקו לטובת הסטת הקו',
  'פירוק שוחה ישנה ופינוי - פירוק תא ביקורת קוטר 100-125 ס"מ, עומק עד 1.75 מ\', לרבות מילוי הבור (דקל 51.010.0210)',
  'אספקה והתקנה שוחת מגוף חדשה - שוחת בקרה עגולה טרומית קוטר פנימי 100 ס"מ, עומק עד 1.25 מ\', כולל תקרה ומכסה B125. (דקל 57.042.0020)',
  'תוספת לשוחה מבטון בקוטר 100 ס"מ עבור תקרה כבדה ומכסה ב.ב. בקוטר 60 ס"מ לעומס 40 טון D400 במקום לעומס 12.5 טון B125 (דקל 57.043.0102)',
  'תוספת עבור סמל למכסה ב.ב. קוטר 50 ס"מ או 60 ס"מ (דקל 57.043.0300)',
].map((description, i) => item(i + 1, { description, unit: 'יח׳' }))
const dekelQuote: PdfQuote = {
  ...baseQuote, status: 'sent', vat_percentage: 0, payment_terms: '',
  project_description: 'העתקת שוחת מגוף - דרך הרים, כיכר עין נטפים. ניתוח חריג שבוצע. מחירים לפי מחירון דקל לבנייה ותשתיות, מהדורת נובמבר 2026.',
  exclusions: 'ההצעה אינה כוללת עבודות שלא צוינו במפורש.\nההצעה אינה כוללת טיפול בתשתיות נסתרות שלא סומנו מראש.\nההצעה כפופה לאישור המזמין ולתיאום גישה לאתר.',
  price_adjustments: [
    { id: 'a', type: 'addition', name: 'תוספת אילת', valueType: 'percentage', percentage: 9 },
    { id: 'b', type: 'discount', name: 'הנחת מכרז', valueType: 'percentage', percentage: 4.5 },
  ],
}
const signedCreator = { full_name: 'בודק מערכת', job_title: '', signature_url: pngDataUrl(120, 40) }

const pageCount = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b(?!s)/g) ?? []).length

describe('BiDi text helpers', () => {
  it('stripBidiControlChars removes LRM/RLM, embeddings and isolates', () => {
    expect(stripBidiControlChars(`א${LRM}ב${RLM}ג${RLI}ד${PDI}ה‫ו‬`)).toBe('אבגדהו')
  })
  it('fixRtlText strips pasted controls and appends exactly one RLM per non-empty line', () => {
    const out = fixRtlText(`שורה ${RLI}אחת${PDI}.\n\nשורה שתיים`)
    expect(out).toBe(`שורה אחת.${RLM}\n\nשורה שתיים${RLM}`)
    expect(BIDI_CONTROLS.test(out)).toBe(false)
  })
})

describe('QuotePDF rendering', () => {
  it('renders a short quote (adjustments, optional item, pasted BiDi chars) on one page', async () => {
    const pdf = await render({ items: shortItems })
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF')
    expect(pageCount(pdf)).toBe(1)
  })

  it('renders overall (lump-sum) pricing mode', async () => {
    const pdf = await render({
      quote: { ...baseQuote, pricing_mode: 'overall', manual_total: 38500 },
      items: shortItems,
    })
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF')
  })

  it('paginates a long quote across several pages', async () => {
    const pdf = await render({ items: longItems })
    expect(pageCount(pdf)).toBeGreaterThanOrEqual(3)
  })

  it('renders an empty quote and one without a creator', async () => {
    expect(pageCount(await render({ items: [] }))).toBe(1)
    expect(pageCount(await render({ items: shortItems, creator: null }))).toBe(1)
  })

  it('renders a portrait project photo beside the client details (short quote stays on one page)', async () => {
    const pdf = await render({
      items: shortItems,
      projectImageUrl: pngDataUrl(45, 80), projectImageCaption: `חזית ${RLI}צפונית${PDI}`,
      projectImageOrientation: 'portrait',
    })
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF')
    expect(pageCount(pdf)).toBe(1)
  })

  it('a portrait photo takes less page-1 space than the landscape block', async () => {
    const img = pngDataUrl(45, 80)
    const portrait = await render({ items: longItems, projectImageUrl: img, projectImageOrientation: 'portrait' })
    const landscape = await render({ items: longItems, projectImageUrl: pngDataUrl(80, 45), projectImageOrientation: 'landscape' })
    expect(pageCount(portrait)).toBeGreaterThanOrEqual(3)
    expect(pageCount(portrait)).toBeLessThanOrEqual(pageCount(landscape))
  })

  it('keeps the whole item table and its totals on page 1; exclusions and signature go to page 2', async () => {
    const { pdf, selected } = await renderWithLayout({ quote: dekelQuote, items: dekelItems, creator: signedCreator })
    expect(selected).toBe('D-terms-detached-6')
    expect(pageCount(pdf)).toBe(2)
  })

  it('a short quote whose closing block fits still uses one page', async () => {
    const { selected } = await renderWithLayout({ quote: dekelQuote, items: dekelItems.slice(0, 2), creator: signedCreator })
    expect(selected).toMatch(/^A/)
  })

  // Under-estimated row heights make react-pdf overflow a page on its own (an
  // unplanned extra page, splitting the layout). The planned and rendered page
  // counts must match for typical long quotes.
  it('renders exactly the planned number of pages', async () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ ...dekelItems[i % dekelItems.length], item_number: i + 1 }))
    const cases: (Partial<QuotePDFProps> & { items: PdfItem[] })[] = [
      { items: shortItems },
      { items: longItems },
      { quote: dekelQuote, items: dekelItems, creator: signedCreator },
      { quote: dekelQuote, items: many(9), creator: signedCreator },
      { quote: dekelQuote, items: many(14), creator: signedCreator },
      { quote: dekelQuote, items: many(30), creator: signedCreator },
      { quote: { ...dekelQuote, payment_terms: 'שוטף + 30' }, items: longItems.slice(0, 12), creator: signedCreator },
    ]
    for (const props of cases) {
      const { pdf, plannedPages, selected } = await renderWithLayout(props)
      expect(pageCount(pdf), `${props.items.length} items, layout ${selected}`).toBe(plannedPages)
    }
  })

  // Regression: in a warm server instance a long quote rendered after a short
  // one crashed with "Cannot read properties of undefined (reading 'id')"
  // (fontkit glyph cache). resetPdfFonts() before each render prevents it.
  it('renders short and long quotes back-to-back in one process', async () => {
    for (const items of [shortItems, longItems, shortItems, longItems, longItems]) {
      const pdf = await render({ items })
      expect(pdf.subarray(0, 4).toString()).toBe('%PDF')
    }
  })
})
