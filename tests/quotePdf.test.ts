import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import React from 'react'
import { describe, it, expect } from 'vitest'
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
