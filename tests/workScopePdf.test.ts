import fs from 'node:fs'
import React from 'react'
import { describe, it, expect } from 'vitest'
import { renderToBuffer } from '@react-pdf/renderer'
import { WorkScopePDF } from '@/lib/pdf/WorkScopePDF'
import { resetPdfFonts } from '@/lib/pdf/fonts'
import { buildWorkScope } from '@/lib/workScope'
import { buildWorkScopeFilename, inlineDisposition } from '@/lib/share/shareQuotePdf'

const texts: [string, string, number, string][] = [
  ['העתקת מגוף קיים - התקנת מגוף/שסתום קוטר "4 על קו קיים, לרבות ניתוק וניקוז הקו הקיים ופירוק מגוף ישן במידה ונדרש (דקל 57.021.0604)', 'יח׳', 1, ''],
  ['חפירה בעבודת ידיים לגילוי מתקנים תת-קרקעיים (דקל 01.020.3050)\nחפירה משני צידי הקו לטובת הסטת הקו', 'מ״ק', 25, ''],
  ['יסודות בטון ב־30 בדרגת חשיפה 5 (דקל 02.011.0025 + 02.086.0065)', 'מ״ק', 8.5, JSON.stringify([{ text: 'בטון ב־30, 1,480 ₪/מ״ק, בתוספת 19.60 ₪/מ״ק לחשיפה 5.', bold: false }, { text: 'בתיאום מול התאגיד', bold: true }])],
  ['1. פירוק שוחה ישנה ופינוי\n2. מילוי הבור\n3. הידוק בשכבות של 20 ס"מ', 'קומפלט', 1, ''],
]
const source = (n: number) => ({
  quote_number: '14122026-01', client_name: 'לקוח בדיקה (חכ"א)', client_address: 'דרך הרים, אילת', client_contact: 'חן 050-0000000',
  project_description: 'העתקת שוחת מגוף. מחירים לפי מחירון דקל לבנייה ותשתיות, מהדורת נובמבר 2026.',
  exclusions: 'ההצעה אינה כוללת עבודות שלא צוינו במפורש.\nההצעה כפופה לאישור המזמין ולתיאום גישה לאתר.\n\n*מחיר פאושלי*',
  quote_items: Array.from({ length: n }, (_, i) => {
    const [description, unit, quantity, notes] = texts[i % texts.length]
    return { item_number: i + 1, description, unit, quantity, notes, is_optional: i === 5 }
  }),
})

async function render(n: number, photo?: 'portrait' | 'landscape') {
  const logo = 'data:image/png;base64,' + fs.readFileSync('public/company-logo.png').toString('base64')
  resetPdfFonts()
  const el = React.createElement(WorkScopePDF, {
    scope: buildWorkScope(source(n)).scope, itemImages: n > 1 ? { 2: [logo, logo] } : {},
    company: { company_name: 'חברת בדיקה בע"מ', phone: '08-0000000' }, logoUrl: logo, preparedBy: 'בודק מערכת',
    issueDate: '2027-01-01', projectImageUrl: photo ? logo : null, projectImageOrientation: photo,
  })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return renderToBuffer(el as any)
}
const pageCount = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b(?!s)/g) ?? []).length

describe('WorkScopePDF', () => {
  it('renders a short scope on one page and a long one on several', async () => {
    const short = await render(6)
    const long = await render(28, 'landscape')
    expect(pageCount(short)).toBe(1)
    expect(pageCount(long)).toBeGreaterThanOrEqual(2)
    expect(pageCount(await render(1, 'portrait'))).toBe(1)
    if (process.env.PDF_OUT) {
      fs.writeFileSync(`${process.env.PDF_OUT}/scope_short.pdf`, short)
      fs.writeFileSync(`${process.env.PDF_OUT}/scope_long.pdf`, long)
    }
  })
  it('has a Hebrew filename without characters Windows forbids', () => {
    expect(buildWorkScopeFilename('14122026-01', 'החברה הכלכלית אילת (חכ"א)')).toBe('תכולת עבודה - החברה הכלכלית אילת (חכא) - 14122026-01.pdf')
    expect(buildWorkScopeFilename(null, null)).toBe('תכולת עבודה.pdf')
  })
  it('sends the Hebrew name in a valid header', () => {
    const name = buildWorkScopeFilename('14122026-01', 'לקוח (א)')
    const header = new Headers({ 'Content-Disposition': inlineDisposition(name, 'work-scope.pdf') }).get('Content-Disposition')!
    expect(header).toMatch(/^[\x20-\x7e]+$/)
    expect(decodeURIComponent(header.split("filename*=UTF-8''")[1])).toBe(name)
  })
})
