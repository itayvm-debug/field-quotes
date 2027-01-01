import path from 'path'
import React from 'react'
import {
  Document,
  Page,
  View,
  Text,
  Image,
  StyleSheet,
} from '@react-pdf/renderer'
import { parseNotes } from '@/lib/notesFormat'
import { applyPriceAdjustments, parsePriceAdjustments, adjustmentDisplayLabel } from '@/lib/priceAdjustments'
import { formatRevisionNumber } from '@/lib/revisionNumber'
import { getQuoteBaseTotal } from '@/lib/calculations'
import type { PriceAdjustment } from '@/lib/priceAdjustments'
import { registerHeebo, resetPdfFonts } from './fonts'

// ── Local fonts (bundled in /public/fonts) — see lib/pdf/fonts.ts ─────────────
registerHeebo()
export { resetPdfFonts }

// ── Company brand colors ──────────────────────────────────────────────────────
const ORANGE = '#E86510'
const BLACK = '#1A1A1A'
const WHITE = '#FFFFFF'
const GRAY_LIGHT = '#F5F5F5'
const GRAY_MID = '#EBEBEB'
const GRAY_TEXT = '#666666'

// ── Helpers ───────────────────────────────────────────────────────────────────
const fmtCurrency = (n: number) => {
  const abs = Math.abs(n)
  const str = abs.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${n < 0 ? '-' : ''}${String.fromCharCode(0x20aa)}${str}`
}

const fmtDate = (s: string | null | undefined) => {
  if (!s) return ''
  const [y, m, d] = s.split('-')
  return `${d || ''}.${m || ''}.${y || ''}`
}

// Strips stray BiDi control chars from user text first (see stripBidiControlChars),
// then appends one RLM per non-empty line to anchor RTL direction.
export const fixRtlText = (text: string) =>
  stripBidiControlChars(text).split('\n').map((line) => (line.trim() ? line + '‏' : line)).join('\n')

const PRICING_TYPE_LABELS: Record<string, string> = {
  lump_sum: 'הצעה פאושלית',
  measured: 'הצעה למדידה',
  budgetary: 'הצעת אומדן / תקציבית',
  daywork: 'עבודה יומית / רג׳י',
}

// ── Types ─────────────────────────────────────────────────────────────────────
export interface PdfItemImage {
  storage_path: string
  signedUrl: string
  include_in_pdf: boolean
}

export interface PdfItem {
  item_number: number
  description: string
  unit: string
  quantity: number
  unit_price: number
  notes: string
  is_optional?: boolean
  images: PdfItemImage[]
}

export interface PdfQuote {
  quote_number: string | null
  revision_number?: number | null
  status: string
  client_name: string
  client_address: string
  client_contact: string
  project_description: string
  quote_date: string
  valid_until: string | null
  payment_terms: string
  exclusions: string
  vat_percentage: number
  price_adjustments?: PriceAdjustment[]
  quote_pricing_type?: string | null
  pricing_mode?: 'items' | 'overall' | null
  manual_total?: number | null
}

export interface PdfCompany {
  company_name: string
  company_id_number: string
  address: string
  phone: string
  email: string
  footer_text: string
}

export interface PdfCreator {
  full_name: string
  job_title: string
  signature_url: string | null
}

export interface QuotePDFProps {
  quote: PdfQuote
  items: PdfItem[]
  company: PdfCompany
  logoUrl: string | null
  creator?: PdfCreator | null
  projectImageUrl?: string | null
  projectImageCaption?: string | null
  projectImageFit?: 'cover' | 'contain'
  /** 'portrait' → image sits beside the client details instead of in its own block. */
  projectImageOrientation?: 'portrait' | 'landscape'
}

// Portrait project photo beside the client details (3:4 frame)
const PORTRAIT_IMAGE_W = 96
const PORTRAIT_IMAGE_H = 128

// ── Styles ────────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  page: {
    fontFamily: 'Heebo',
    fontSize: 9,
    paddingTop: 0,
    paddingBottom: 40,
    paddingHorizontal: 0,
    color: BLACK,
    backgroundColor: WHITE,
  },

  // ── Top header band ─────────────────────────────────────────────────────────
  topBand: {
    backgroundColor: WHITE,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 28,
    paddingTop: 10,
    paddingBottom: 6,
  },
  topBandLeft: {
    flexDirection: 'column',
    alignItems: 'flex-start',
  },
  topBandRight: {
    flexDirection: 'column',
    alignItems: 'flex-end',
  },
  companyName: {
    fontFamily: 'Heebo',
    fontWeight: 'bold',
    fontSize: 13,
    color: BLACK,
    textAlign: 'right',
  },
  companyDetail: {
    fontSize: 8,
    color: GRAY_TEXT,
    textAlign: 'right',
    marginTop: 1,
  },
  logo: {
    height: 54,
    width: 112,
    objectFit: 'contain',
  },

  // ── Orange accent line ───────────────────────────────────────────────────────
  orangeLine: {
    height: 4,
    backgroundColor: ORANGE,
  },

  // ── Quote title bar ──────────────────────────────────────────────────────────
  titleBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 28,
    paddingVertical: 6,
    backgroundColor: GRAY_LIGHT,
    borderBottomWidth: 1,
    borderBottomColor: GRAY_MID,
  },
  quoteTitle: {
    fontWeight: 'bold',
    fontSize: 16,
    color: BLACK,
    textAlign: 'right',
  },
  quoteMeta: {
    textAlign: 'left',
    flexDirection: 'column',
    alignItems: 'flex-start',
  },
  quoteNumber: {
    fontWeight: 'bold',
    fontSize: 11,
    color: ORANGE,
    textAlign: 'left',
  },
  quoteDateText: {
    fontSize: 8,
    color: GRAY_TEXT,
    textAlign: 'left',
    marginTop: 2,
  },

  // ── Body ─────────────────────────────────────────────────────────────────────
  body: {
    paddingHorizontal: 28,
    paddingTop: 8,
  },

  // ── Client section ──────────────────────────────────────────────────────────
  sectionCard: {
    backgroundColor: GRAY_LIGHT,
    borderRadius: 4,
    padding: 8,
    marginBottom: 6,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginBottom: 5,
  },
  sectionTitleDot: {
    width: 3,
    height: 11,
    backgroundColor: ORANGE,
    marginRight: 6,
    borderRadius: 1,
  },
  sectionTitle: {
    fontWeight: 'bold',
    fontSize: 9,
    color: BLACK,
    textAlign: 'right',
  },
  fieldRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginBottom: 3,
  },
  fieldLabel: {
    fontSize: 7.5,
    color: GRAY_TEXT,
    textAlign: 'right',
  },
  fieldValue: {
    fontSize: 9,
    fontWeight: 'bold',
    color: BLACK,
    textAlign: 'right',
  },

  // ── Table ────────────────────────────────────────────────────────────────────
  tableContainer: {
    marginBottom: 8,
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#F2F2F2',
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderBottomWidth: 2,
    borderBottomColor: ORANGE,
  },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: 3,
    paddingHorizontal: 6,
  },
  // Bottom border lives on the ITEM WRAPPER (not tableRow) so the separator line
  // appears after all item content (description + notes + images), not just the first row.
  itemWrapper: {
    borderBottomWidth: 1,
    borderBottomColor: '#C0C0C0',
  },
  tableRowAlt: {
    backgroundColor: GRAY_LIGHT,
  },
  thText: {
    fontWeight: 'bold',
    fontSize: 8,
    color: BLACK,
    textAlign: 'right',
  },
  tdText: {
    fontSize: 8.5,
    color: BLACK,
    textAlign: 'right',
  },
  tdNum: {
    fontSize: 8.5,
    color: BLACK,
    textAlign: 'left',
  },
  notesRow: {
    paddingHorizontal: 6,
    paddingTop: 2,
    paddingBottom: 4,
    backgroundColor: '#FAFAFA',
  },
  notesText: {
    fontSize: 7.5,
    color: GRAY_TEXT,
    textAlign: 'right',
  },

  // RTL column order (visual right->left): מס׳ | תיאור עבודה | יח׳ | כמות | מחיר יח׳ | סה״כ
  // Fixed widths (not flex) so react-pdf wraps text within a hard boundary.
  // Total: 17+17+8+9+44+5 = 100%
  colTotal: { width: '17%' },
  colPrice: { width: '17%' },
  colQty:   { width: '8%' },
  colUnit:  { width: '9%' },
  colDesc:  { width: '44%', paddingLeft: 10, paddingRight: 5 },
  colNum:   { width: '5%' },

  tableRowOptional: {
    backgroundColor: '#FFFBEB',
  },
  optionalLabel: {
    fontSize: 6.5,
    color: '#92400E',
    fontWeight: 'bold' as never,
    textAlign: 'right' as never,
    marginBottom: 1,
  },
  optionalFootnote: {
    marginTop: 6,
    paddingHorizontal: 6,
  },
  optionalFootnoteText: {
    fontSize: 7.5,
    color: '#92400E',
    textAlign: 'right' as never,
  },

  // ── Optional-item summary rows (inside summaryBox, below main orange total) ───
  optionalInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderTopWidth: 1,
    borderTopColor: '#FDE68A',
    backgroundColor: '#FFFBEB',
  },
  optionalInfoLabel: {
    fontSize: 7.5,
    color: '#92400E',
    textAlign: 'right' as never,
  },
  optionalInfoValue: {
    fontSize: 7.5,
    color: '#92400E',
    textAlign: 'left' as never,
  },
  grandTotalOptionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: '#F3F4F6',
    borderTopWidth: 1,
    borderTopColor: '#D1D5DB',
  },
  grandTotalOptionsLabel: {
    fontSize: 7.5,
    fontWeight: 'bold' as never,
    color: '#374151',
    textAlign: 'right' as never,
  },
  grandTotalOptionsValue: {
    fontSize: 7.5,
    fontWeight: 'bold' as never,
    color: '#374151',
    textAlign: 'left' as never,
  },

  // ── Images ───────────────────────────────────────────────────────────────────
  imageGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    paddingHorizontal: 6,
    paddingBottom: 6,
    backgroundColor: '#FAFAFA',
  },
  itemImage: {
    width: 64,
    height: 64,
    objectFit: 'cover',
    borderRadius: 2,
  },

  // ── Financial summary ────────────────────────────────────────────────────────
  summaryWrapper: {
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  summaryBox: {
    width: 220,
    borderRadius: 4,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: GRAY_MID,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: GRAY_MID,
  },
  summaryLabel: {
    fontSize: 8.5,
    color: GRAY_TEXT,
    textAlign: 'right',
  },
  summaryValue: {
    fontSize: 8.5,
    color: BLACK,
    textAlign: 'left',
  },
  summaryTotalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: ORANGE,
  },
  summaryTotalLabel: {
    fontWeight: 'bold',
    fontSize: 10,
    color: WHITE,
    textAlign: 'right',
  },
  summaryTotalValue: {
    fontWeight: 'bold',
    fontSize: 10,
    color: WHITE,
    textAlign: 'left',
  },

  // ── Terms ────────────────────────────────────────────────────────────────────
  termSection: {
    borderTopWidth: 1,
    borderTopColor: GRAY_MID,
    paddingTop: 6,
    marginBottom: 8,
  },
  termRow: {
    marginBottom: 4,
  },
  termLabel: {
    fontSize: 7.5,
    fontWeight: 'bold',
    color: ORANGE,
    textAlign: 'right',
    marginBottom: 1,
  },
  termValue: {
    fontSize: 8.5,
    color: BLACK,
    textAlign: 'right',
  },

  // ── Signature ────────────────────────────────────────────────────────────────
  signatureSection: {
    borderTopWidth: 1,
    borderTopColor: GRAY_MID,
    paddingTop: 6,
    marginBottom: 6,
    alignItems: 'flex-end',
  },
  signatureImage: {
    height: 36,
    maxWidth: 120,
    objectFit: 'contain',
    marginBottom: 4,
  },
  signatureGreeting: {
    fontSize: 8.5,
    color: GRAY_TEXT,
    textAlign: 'right',
    marginBottom: 2,
  },
  signatureName: {
    fontSize: 9,
    fontWeight: 'bold',
    color: BLACK,
    textAlign: 'right',
  },
  signatureCompany: {
    fontSize: 8,
    color: GRAY_TEXT,
    textAlign: 'right',
    marginTop: 1,
  },

  // ── Project image block ───────────────────────────────────────────────────────
  projectImageBlock: {
    marginBottom: 4,
  },
  projectImageInner: {
    alignItems: 'center',
    marginTop: 2,
  },
  projectImageImg: {
    width: '58%',
    maxHeight: 120,
    borderRadius: 3,
  },
  projectImageCaption: {
    fontSize: 8,
    color: GRAY_TEXT,
    textAlign: 'center',
    marginTop: 2,
  },
  // Portrait photo: a side column inside the client card (left edge, RTL end)
  clientCardRow: {
    flexDirection: 'row',
    gap: 10,
  },
  projectImageSide: {
    width: PORTRAIT_IMAGE_W,
    alignItems: 'center',
  },
  projectImageSideImg: {
    width: PORTRAIT_IMAGE_W,
    height: PORTRAIT_IMAGE_H,
    borderRadius: 3,
  },
  projectImageSideCaption: {
    fontSize: 7,
    color: GRAY_TEXT,
    textAlign: 'center',
    marginTop: 2,
    width: PORTRAIT_IMAGE_W,
  },

  // ── Draft watermark ──────────────────────────────────────────────────────────
  watermarkContainer: {
    position: 'absolute',
    top: '38%',
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  watermarkInner: {
    transform: 'rotate(-35deg)',
  },
  watermarkText: {
    fontFamily: 'Heebo',
    fontWeight: 'bold',
    fontSize: 100,
    color: '#9CA3AF',
    opacity: 0.25,
    letterSpacing: 8,
  },

  // ── Footer ───────────────────────────────────────────────────────────────────
  footer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
  },
  footerLine: {
    height: 3,
    backgroundColor: ORANGE,
  },
  footerRow: {
    alignItems: 'center',
    paddingTop: 5,
    paddingBottom: 2,
    paddingHorizontal: 28,
    backgroundColor: GRAY_LIGHT,
  },
  footerCompanyRow: {
    alignItems: 'center',
    paddingBottom: 5,
    paddingHorizontal: 28,
    backgroundColor: GRAY_LIGHT,
  },
  footerText: {
    textAlign: 'center',
    fontSize: 7,
    color: GRAY_TEXT,
  },
  footerPageNum: {
    fontSize: 7.5,
    color: GRAY_TEXT,
    textAlign: 'center' as never,
    fontWeight: 'bold' as never,
  },

  // ── Compact continuation header ───────────────────────────────────────────────
  // NOTE: marginHorizontal:-28 was originally needed because the band lived inside
  // s.body (paddingHorizontal:28). In the new multi-Page structure it is placed
  // directly in the Page (paddingHorizontal:0), so we override it to 0 at render time.
  continuationBand: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 28,
    paddingVertical: 5,
    marginHorizontal: -28,
    backgroundColor: WHITE,
  },
  continuationBandLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  continuationBandRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginRight: -18,
  },
  continuationOrangeLine: {
    height: 3,
    backgroundColor: ORANGE,
    marginHorizontal: -28,
  },
  logoSmall: {
    height: 22,
    width: 48,
    objectFit: 'contain',
  },
  continuationCompanyName: {
    fontWeight: 'bold',
    fontSize: 10,
    color: BLACK,
    textAlign: 'right',
  },
  continuationQuoteTitle: {
    fontWeight: 'bold',
    fontSize: 9,
    color: BLACK,
  },
  continuationQuoteNum: {
    fontSize: 8,
    fontWeight: 'bold' as never,
    color: ORANGE,
  },
  continuationLabel: {
    fontSize: 8,
    fontWeight: 'bold' as never,
    color: GRAY_TEXT,
    textAlign: 'right' as never,
    marginTop: 8,
    marginBottom: 4,
  },

  // Shown at the bottom of a page when more items continue on the next page
  continuationHint: {
    marginTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#F5A05A',
    paddingVertical: 4,
    backgroundColor: '#FFF7F0',
    alignItems: 'center' as never,
  },
  continuationHintText: {
    fontSize: 8,
    color: '#B45309',
    textAlign: 'center' as never,
  },
})

// ── Inline bold renderer — parses **text** markers ────────────────────────────
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function renderBoldText(rawText: string, style: any) {
  const text = fixRtlText(rawText)
  const segments = text.split(/(\*\*[^*\n]+\*\*)/g)
  if (segments.length === 1) {
    return <Text style={style}>{text}</Text>
  }
  return (
    <Text style={style}>
      {segments.map((seg, i) =>
        seg.startsWith('**') && seg.endsWith('**') ? (
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          <Text key={i} style={{ fontWeight: 'bold' as any }}>{seg.slice(2, -2)}</Text>
        ) : (
          <Text key={i}>{seg}</Text>
        )
      )}
    </Text>
  )
}


// ── Numbered-line description renderer ───────────────────────────────────────
// Detects lines of the form "1. text" inside a description and renders them as
// a two-column flex row so the digit stays pinned to the right side regardless
// of RTL BiDi resolution.  Non-numbered lines use the existing renderBoldText path.
const NUMBERED_LINE_RE = /^(\d+)\.\s+(.+)$/

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function renderDescriptionBlock(rawText: string, style: any): React.ReactElement {
  const lines = rawText.split(/\r?\n/)
  const hasNumbered = lines.some((l) => NUMBERED_LINE_RE.test(l.trim()))

  if (!hasNumbered) {
    return renderBoldText(rawText, style)
  }

  return (
    <View>
      {lines.map((line, idx) => {
        const match = line.trim().match(NUMBERED_LINE_RE)
        if (match) {
          const [, num, text] = match
          return (
            // Number pinned to the right; text fills the remaining width.
            // Second child in LTR flex = rightmost = correct for RTL numbered lists.
            <View key={idx} style={{ flexDirection: 'row', marginBottom: 1 }}>
              {renderBoldText(text, { ...style, flex: 1, textAlign: 'right' })}
              {/* row-reverse: first child (digit) sits at the right edge,
                  period is placed immediately to its left — bypasses BiDi */}
              <View style={{ flexDirection: 'row-reverse', width: 20 }}>
                <Text style={style}>{num}</Text>
                <Text style={style}>.</Text>
              </View>
            </View>
          )
        }
        if (line.trim() === '') {
          return <Text key={idx} style={style}>{' '}</Text>
        }
        return <View key={idx}>{renderBoldText(line, style)}</View>
      })}
    </View>
  )
}

// Strip Unicode directional control characters before PDF rendering.
// react-pdf/PDFKit renders them as visible glyphs instead of invisible
// formatting hints, producing garbled artifacts (i, g, etc.).
export function stripBidiControlChars(text: string): string {
  return text.replace(/[‎‏‪-‮⁦-⁩]/g, '')
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function renderNoteLines(rawText: string, style: any): React.ReactElement[] {
  const paras = parseNotes(rawText).filter((p) => p.text.trim())
  if (paras.length === 0) return []
  return [
    <Text key="lbl" style={style}>{'הערה'}</Text>,
    ...paras.map((para, idx): React.ReactElement => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const paraStyle: any = para.bold ? { ...style, fontWeight: 'bold' } : style
      // fixRtlText appends U+200F (RLM) after each line — same as exclusions/descriptions.
      // Without it, trailing neutral punctuation (e.g. ".") resolves to LTR paragraph
      // direction and appears at the wrong visual position.
      const text = fixRtlText(stripBidiControlChars(para.text).trim())
      return <Text key={idx} style={paraStyle}>{text}</Text>
    }),
  ]
}

// ── Section title helper ───────────────────────────────────────────────────────
function SectionTitle({ children }: { children: string }) {
  return (
    <View style={s.sectionTitleRow}>
      <Text style={s.sectionTitle}>{children}</Text>
      <View style={s.sectionTitleDot} />
    </View>
  )
}

// ── Page-split helpers ────────────────────────────────────────────────────────
// Layout constants shared by styles and estimateItemHeight so a style tweak
// automatically updates the height budget without a separate manual edit.
//
// All measurements are in pt. Heebo renders Hebrew at ~1.5× lineHeight factor
// (not 1.3× like Latin), so fontSize 8.5 → ~13pt and fontSize 7.5 → ~11pt.
//
// desc column effective width: A4(595) – body.paddingH(28×2) = 539pt; 44% = 237pt;
// minus colDesc.paddingLeft(10)+paddingRight(5) = 222pt.
// Hebrew chars in Heebo at 8.5pt ≈ 5.5–6pt wide → conservative 36 chars/line.
//
// notesRow spans full itemWrapper width (539 – notesRow.paddingH(6×2) = 527pt).
// Notes rarely wrap; 60 chars/line is still conservative.
const LAYOUT = {
  // tableRow.paddingVertical:3×2=6  + Heebo 8.5pt×1.5≈13pt line + itemWrapper.border:1 + 4pt buffer
  // Buffer reduced 6→4: react-pdf sub-pixel rounding accounted for, no hidden margin-bottom on rows.
  itemRowBase:          24,
  descLineHeight:       13,   // Heebo fontSize 8.5 × 1.5
  // 222pt effective desc column width. Measured on a real quote (Dekel-style Hebrew
  // with numbers): full lines hold ~54 chars. 48 keeps ~10% margin for word wrapping.
  // 42 over-estimated long descriptions by ~35% and left page 1 a third empty.
  // Explicit line breaks are counted separately (see estimateTextLines).
  descCharsPerLine:     48,
  optionalLabelHeight:  10,   // optionalLabel fontSize 6.5 + marginBottom:1
  // notesRow: paddingTop:2 + paddingBottom:4 = 6pt; label "הערה" at 7.5×1.5≈11pt
  notesBase:            17,   // 6 (padding) + 11 (label line)
  notesLineHeight:      11,   // Heebo fontSize 7.5 × 1.5
  // 527pt effective notes width / 5.5pt avg char ≈ 96 chars/line.
  // 72 chars keeps a wide safety margin against very wide characters or punctuation.
  notesCharsPerLine:    72,
  // imageGrid: image.height:64 + imageGrid.paddingBottom:6; gap:4 between rows
  imageRowHeight:       70,   // 64 + 6
  imageRowGap:           4,
  imagesPerRow:          7,   // floor((527pt – gap overhead) / (64+4)pt per slot)
} as const

// Rendered line count of a text block: every explicit line break starts a new line,
// and each paragraph wraps by its own length.
function estimateTextLines(text: string, charsPerLine: number): number {
  return text
    .split(/\r?\n/)
    .reduce((acc, line) => acc + Math.max(1, Math.ceil(line.length / charsPerLine)), 0)
}

function estimateItemHeight(item: PdfItem): number {
  const descLines = estimateTextLines(item.description, LAYOUT.descCharsPerLine)
  let h = LAYOUT.itemRowBase + (descLines - 1) * LAYOUT.descLineHeight
  if (item.is_optional) h += LAYOUT.optionalLabelHeight
  if (item.notes) {
    const notesParas = parseNotes(item.notes).filter((p) => p.text.trim())
    if (notesParas.length > 0) {
      const contentLines = notesParas.reduce((acc, p) => {
        const sublines = p.text.split('\n')
        return acc + sublines.reduce((s, l) => s + Math.max(1, Math.ceil(l.length / LAYOUT.notesCharsPerLine)), 0)
      }, 0)
      h += LAYOUT.notesBase + contentLines * LAYOUT.notesLineHeight
    }
  }
  const pdfImages = item.images.filter((img) => img.include_in_pdf && img.signedUrl)
  if (pdfImages.length > 0) {
    const imageRows = Math.ceil(pdfImages.length / LAYOUT.imagesPerRow)
    h += imageRows * LAYOUT.imageRowHeight + (imageRows - 1) * LAYOUT.imageRowGap
  }
  return h
}

// Estimates the rendered height of the closing block (financial summary, payment terms,
// optional footnote, exclusions, signature). Used to reserve space and decide layout.
//
// Values derived from stylesheet measurements (Heebo font, ~1.5× line-height factor):
//   summaryRow: paddingV:4×2=8 + text(8.5pt):13 + border:1 = 22pt/row
//   summaryTotalRow: paddingV:5×2=10 + text(10pt):15 = 25pt
//   summaryBox overhead (borders + container marginBottom): 10pt
//   Payment terms column (~307pt wide → ~56 chars/line):
//     termLabel(9pt):12 + termValue(8.5pt):13/line + paddingTop:2
//   Exclusions overhead: border:1+paddingTop:(compact?2:5)+marginTop:(compact?1:4)+
//     marginBottom:(compact?2:6)+label:12  →  28pt normal / 18pt compact
//   Exclusion per-line: 8.5pt font → 13pt; full-width 539pt → ~96 chars/line
//   Signature: border:1+paddingTop:(compact?4:6)+greeting:15+name:14+company:13+
//     imageH:40+marginBottom:(compact?3:6)
//     With image: 95pt normal / 90pt compact; without image: 55pt normal / 46pt compact
// The closing block has two parts that can sit on different pages:
//   money — summary box, payment terms, optional-items footnote
//   terms — exclusions and signature
function estimateClosingParts({
  adjCount,
  hasOptionalItems,
  paymentTermsText,
  exclusionsText,
  hasSignature,
  hasSignatureImage,
  compact = false,
}: {
  adjCount: number
  hasOptionalItems: boolean
  paymentTermsText: string
  exclusionsText: string
  hasSignature: boolean
  hasSignatureImage: boolean
  compact?: boolean
}): { moneyH: number; termsH: number } {
  // summaryBox: 2 regular rows (subtotal + VAT) + 1 total row + overhead
  let summaryBoxH = 2 * 22 + 25 + 10
  if (adjCount > 0) summaryBoxH += (adjCount + 1) * 22  // adj rows + "after adj" row
  if (hasOptionalItems) summaryBoxH += 18 + 20           // optionalInfoRow + grandTotalOptionsRow

  // paymentTerms column (~307pt wide, ~56 chars/line)
  let payTermsH = 0
  if (paymentTermsText) {
    const lines = estimateTextLines(paymentTermsText, 56)
    payTermsH = 14 + lines * 13  // overhead(termLabel:12 + paddingTop:2) + lines
  }

  // flex row: taller of summaryBox or payTerms + marginBottom
  const firstRowH = Math.max(summaryBoxH, payTermsH) + (compact ? 2 : 6)

  // optional footnote (below flex row)
  const optFootnoteH = hasOptionalItems ? 17 : 0  // marginTop:6 + text(7.5pt):11

  // exclusions (~96 chars/line, 8.5pt font → 13pt/line)
  let exclusionsH = 0
  if (exclusionsText) {
    const overhead = compact ? 18 : 28  // border+paddingTop+marginTop+marginBottom+label
    const lines = estimateTextLines(exclusionsText, 96)
    exclusionsH = overhead + lines * 13
  }

  // signature
  let signatureH = 0
  if (hasSignature) {
    signatureH = hasSignatureImage ? (compact ? 90 : 95) : (compact ? 46 : 55)
  }

  return { moneyH: firstRowH + optFootnoteH, termsH: exclusionsH + signatureH }
}

function estimateClosingBlockHeight(args: Parameters<typeof estimateClosingParts>[0]): number {
  const { moneyH, termsH } = estimateClosingParts(args)
  return moneyH + termsH
}

// Estimates the height of the project image block on page 1.
// SectionTitle ~19pt + marginTop:2 + image(maxHeight:120):116 + optional caption(text:12+marginTop:2):14 + marginBottom:4
// → ~141pt without caption, ~155pt with caption
function estimateProjectImageHeight(hasCaption: boolean): number {
  return 19 + 2 + 116 + (hasCaption ? 14 : 0) + 4
}

// Portrait photo sits inside the client card, so only the part of the image column
// taller than the card's normal content (title ~19 + fields ~61 → ~80pt) adds height.
// Uses ~70 instead of 80 to absorb the narrower text columns beside the image.
function estimatePortraitImageExtraHeight(hasCaption: boolean): number {
  const column = PORTRAIT_IMAGE_H + (hasCaption ? 12 : 0)
  return Math.max(0, column - 70)
}

function splitItemsForPages(
  items: PdfItem[],
  firstBudget: number,
  contBudget: number,
): PdfItem[][] {
  if (items.length === 0) return [[]]
  const pages: PdfItem[][] = []
  let currentPage: PdfItem[] = []
  let currentHeight = 0
  let budget = firstBudget
  for (const item of items) {
    const h = estimateItemHeight(item)
    if (currentPage.length > 0 && currentHeight + h > budget) {
      pages.push(currentPage)
      currentPage = [item]
      currentHeight = h
      budget = contBudget
    } else {
      currentPage.push(item)
      currentHeight += h
    }
  }
  if (currentPage.length > 0) pages.push(currentPage)
  return pages
}

// ── PDF Document ───────────────────────────────────────────────────────────────
export function QuotePDF({ quote, items, company, logoUrl, creator, projectImageUrl, projectImageCaption, projectImageFit, projectImageOrientation }: QuotePDFProps) {
  const portraitImage = !!projectImageUrl && projectImageOrientation === 'portrait'
  const isOverallMode = quote.pricing_mode === 'overall'
  const requiredItems = items.filter((i) => !i.is_optional)
  const hasOptional = items.some((i) => i.is_optional)
  // Build draft items needed by getQuoteBaseTotal
  const draftItems = requiredItems.map((i) => ({
    tempId: '', item_number: 0, description: '', unit: '', notes: '',
    quantity: String(i.quantity), unit_price: String(i.unit_price),
    is_optional: false,
  }))
  const subtotal = getQuoteBaseTotal(draftItems, quote.pricing_mode, quote.manual_total)
  const adjResult = applyPriceAdjustments(subtotal, parsePriceAdjustments(quote.price_adjustments))
  const adjustedSubtotal = adjResult.adjustedTotal
  const vatAmount = (adjustedSubtotal * quote.vat_percentage) / 100
  const total = adjustedSubtotal + vatAmount

  // Optional-item totals — display-only, never included in the primary financial figures
  const optionalItems = items.filter((i) => i.is_optional)
  const optionalSubtotal = optionalItems.reduce((sum, i) => sum + i.quantity * i.unit_price, 0)
  const optionalVat = (optionalSubtotal * quote.vat_percentage) / 100
  const grandTotalIncludingOptions = total + optionalSubtotal + optionalVat

  // Local logo fallback
  const localLogo = path.join(process.cwd(), 'public', 'company-logo.png')
  const effectiveLogo = logoUrl ?? localLogo

  // ── Page item budgets ──────────────────────────────────────────────────────
  // A4 = 841pt; page.paddingBottom:40 → usable = 801pt.
  //
  // PAGE_1_CAPACITY: true physical space for items + summary combined on page 1.
  // FIRST_PAGE_ITEMS_BUDGET: conservative items-only budget (safety deducted) so
  //   react-pdf never auto-overflows a Page element when items are many/tall.
  //
  // Page 1 overhead (measured from styles):
  //   topBand       : ~75pt  orangeLine: 4pt  titleBar: ~51pt
  //   body.paddingTop: 8pt   clientCard: ~102pt  tableHeader: ~21pt  → ~261pt
  // Cont overhead: continuationBand:32 + orangeLine:3 + contLabel:23 + header:21 → ~79pt
  const PAGE_USABLE             = 801
  const PAGE_SAFETY_MARGIN      = 20
  // When a project image exists its block is rendered between client card and table,
  // increasing the first-page overhead by ~191–207pt (SectionTitle + 160pt image + optional caption).
  // A portrait image sits beside the client details instead → only its extra height counts.
  const PROJECT_IMAGE_OVERHEAD  = !projectImageUrl
    ? 0
    : portraitImage
      ? estimatePortraitImageExtraHeight(!!projectImageCaption)
      : estimateProjectImageHeight(!!projectImageCaption)
  const FIRST_PAGE_OVERHEAD     = 261 + PROJECT_IMAGE_OVERHEAD
  const CONT_PAGE_OVERHEAD      = 79
  const PAGE_1_CAPACITY         = PAGE_USABLE - FIRST_PAGE_OVERHEAD
  const FIRST_PAGE_ITEMS_BUDGET = PAGE_1_CAPACITY - PAGE_SAFETY_MARGIN
  const CONT_PAGE_ITEMS_BUDGET  = PAGE_USABLE - CONT_PAGE_OVERHEAD - PAGE_SAFETY_MARGIN  // 702pt
  // Extra buffer on single-page fit checks (A / AC) to absorb render-engine
  // sub-pixel rounding and minor font-metric discrepancies in the closing block.
  const CLOSING_SAFETY_MARGIN   = 20
  // Space reserved on every non-last items page for the "המשך סעיפים בעמוד הבא" hint.
  // borderTop:1 + paddingVertical:4+4 + marginTop:4 + text:8 ≈ 18pt
  const CONTINUATION_HINT_HEIGHT = 18

  const allItemsH = items.reduce((acc, it) => acc + estimateItemHeight(it), 0)

  const _closingArgs = {
    adjCount: adjResult.adjustments.length,
    hasOptionalItems: hasOptional,
    paymentTermsText: quote.payment_terms ?? '',
    exclusionsText: quote.exclusions ?? '',
    hasSignature: !!(creator && quote.status !== 'draft'),
    hasSignatureImage: !!(creator?.signature_url),
  }
  const closingBlockH        = estimateClosingBlockHeight({ ..._closingArgs, compact: false })
  const compactClosingBlockH = estimateClosingBlockHeight({ ..._closingArgs, compact: true })
  const { moneyH: closingMoneyH, termsH: closingTermsH } = estimateClosingParts({ ..._closingArgs, compact: false })

  // B (summary-detached) is only valid when page 1 is nearly full. If more unused
  // height than this remains, C (lastItemWithSummary) is preferred — it looks better.
  const SUMMARY_ONLY_UNUSED_MAX = 80

  // ── Layout optimizer ────────────────────────────────────────────────────────
  // Evaluates four candidate layouts and picks the best by score (lower = better).
  //
  //   A  — single page, normal spacing: all items + summary on page 1.
  //   AC — single page, compact spacing: same content; tighter summary gaps (~20pt).
  //        Only offered when A doesn't fit. Prefers one page over two.
  //   C  — greedy split: items distributed across pages, summary on last items page.
  //        Always valid; the default for 2+-page quotes.
  //   B  — summary-detached: all items on page 1, summary-only continuation page.
  //        Only valid when A/AC don't fit, all items fit page 1, AND page 1 is
  //        nearly full (unusedH ≤ SUMMARY_ONLY_UNUSED_MAX). Prevents a sparse page 1.
  //   D  — terms-detached: same item split as C, but only the money part (totals,
  //        payment terms) stays on the last items page; exclusions + signature move
  //        to a closing page. Valid when the whole closing block doesn't fit there but
  //        the money part does. Beats C's lone-item split: the item table and its
  //        totals stay together instead of one item being pushed to a new page.
  //
  // Score weights (lower = better):
  //   0       A  — single page, normal
  //   5       AC — single page, compact
  //   +1000   per extra page beyond 1
  //   +200    when last items page has exactly 1 item (lone-item penalty)
  //   +50     when summary is alone on a continuation page (B)
  //   +30     when exclusions + signature are on a closing page (D)
  //   +0.1    per unused pt on page 1 (tie-breaker)
  //   Infinity for invalid candidates

  // Candidate A: all items + summary, normal spacing ───────────────────────────
  const cA = (() => {
    const threshold = PAGE_1_CAPACITY - CLOSING_SAFETY_MARGIN
    const valid = allItemsH + closingBlockH <= threshold
    const unusedH = Math.max(0, threshold - allItemsH - closingBlockH)
    return {
      name: 'A-single-page',
      valid,
      rejectionReason: valid
        ? ''
        : `items(${Math.round(allItemsH)}) + closing(${Math.round(closingBlockH)}) = ${Math.round(allItemsH + closingBlockH)} > threshold(${threshold})`,
      pages: (valid ? [items.slice()] : [[]]) as PdfItem[][],
      summaryDetached: false,
      compact: false,
      score: valid ? unusedH * 0.1 : Infinity,
    }
  })()

  // Candidate AC: all items + summary, compact spacing ─────────────────────────
  const cAC = (() => {
    const threshold = PAGE_1_CAPACITY - CLOSING_SAFETY_MARGIN
    const aFit = allItemsH + closingBlockH <= threshold
    const valid = !aFit && allItemsH + compactClosingBlockH <= threshold
    const unusedH = Math.max(0, threshold - allItemsH - compactClosingBlockH)
    return {
      name: 'AC-single-page-compact',
      valid,
      rejectionReason: aFit
        ? 'A is better'
        : valid
          ? ''
          : `items(${Math.round(allItemsH)}) + compactClosing(${Math.round(compactClosingBlockH)}) > threshold(${threshold})`,
      pages: (valid ? [items.slice()] : [[]]) as PdfItem[][],
      summaryDetached: false,
      compact: true,
      score: valid ? 5 + unusedH * 0.1 : Infinity,
    }
  })()

  // Candidate C: greedy split, summary on last items page (always valid) ────────
  const cC = (() => {
    // Reserve CONTINUATION_HINT_HEIGHT on every page because we don't know which is
    // last during the split. The last page ends up with a small extra buffer — harmless.
    const split = splitItemsForPages(
      items,
      FIRST_PAGE_ITEMS_BUDGET - CONTINUATION_HINT_HEIGHT,
      CONT_PAGE_ITEMS_BUDGET - CONTINUATION_HINT_HEIGHT,
    )
    const lastIdx = split.length - 1
    const lastPageCap = lastIdx === 0 ? PAGE_1_CAPACITY : CONT_PAGE_ITEMS_BUDGET
    const lastPageH = split[lastIdx].reduce((acc, it) => acc + estimateItemHeight(it), 0)
    if (lastPageH + closingBlockH > lastPageCap && split[lastIdx].length > 1) {
      split.push([split[lastIdx].pop()!])
    }
    const lastItemCount = split[split.length - 1].length
    const page1H = split[0].reduce((acc, it) => acc + estimateItemHeight(it), 0)
    const unusedPage1H = Math.max(0, PAGE_1_CAPACITY - page1H)
    const extraPages = split.length - 1
    const lonePenalty = lastItemCount === 1 && extraPages >= 1 ? 200 : 0
    return {
      name: `C-split-${split.map((p) => p.length).join('-')}`,
      valid: true,
      rejectionReason: '',
      pages: split,
      summaryDetached: false,
      compact: false,
      score: extraPages * 1000 + lonePenalty + unusedPage1H * 0.1,
    }
  })()

  // Candidate B: all items page 1, summary-only continuation page ───────────────
  // Valid only when A/AC don't fit, all items alone fit on page 1, and page 1 is
  // nearly full. When page 1 would have too much empty space, C looks better.
  const cB = (() => {
    const threshold = PAGE_1_CAPACITY - CLOSING_SAFETY_MARGIN
    const aFit  = allItemsH + closingBlockH <= threshold
    const acFit = !aFit && allItemsH + compactClosingBlockH <= threshold
    const itemsFitPage1 = allItemsH <= PAGE_1_CAPACITY
    const unusedH = Math.max(0, PAGE_1_CAPACITY - allItemsH)
    const page1NearlyFull = unusedH <= SUMMARY_ONLY_UNUSED_MAX
    const valid = !aFit && !acFit && itemsFitPage1 && page1NearlyFull
    return {
      name: 'B-summary-detached',
      valid,
      rejectionReason: aFit
        ? 'A is better'
        : acFit
          ? 'AC is better'
          : !itemsFitPage1
            ? `allItemsH(${Math.round(allItemsH)}) > PAGE_1_CAPACITY(${PAGE_1_CAPACITY})`
            : !page1NearlyFull
              ? `page1 unused(${Math.round(unusedH)}pt) > max(${SUMMARY_ONLY_UNUSED_MAX}pt); prefer C`
              : '',
      pages: (valid ? [items.slice()] : [[]]) as PdfItem[][],
      summaryDetached: true,
      compact: false,
      score: valid ? 1000 + 50 + unusedH * 0.1 : Infinity,
    }
  })()

  // Candidate D: C's item split, totals on the last items page, terms on a closing page
  const cD = (() => {
    const split = splitItemsForPages(
      items,
      FIRST_PAGE_ITEMS_BUDGET - CONTINUATION_HINT_HEIGHT,
      CONT_PAGE_ITEMS_BUDGET - CONTINUATION_HINT_HEIGHT,
    )
    const lastIdx = split.length - 1
    const lastPageCap = lastIdx === 0 ? PAGE_1_CAPACITY - CLOSING_SAFETY_MARGIN : CONT_PAGE_ITEMS_BUDGET
    const lastPageH = split[lastIdx].reduce((acc, it) => acc + estimateItemHeight(it), 0)
    const wholeClosingFits = lastPageH + closingBlockH <= (lastIdx === 0 ? PAGE_1_CAPACITY : CONT_PAGE_ITEMS_BUDGET)
    // The "continued on next page" hint sits under the totals
    const moneyFits = lastPageH + closingMoneyH + CONTINUATION_HINT_HEIGHT <= lastPageCap
    const valid = closingTermsH > 0 && !wholeClosingFits && moneyFits
    const page1H = split[0].reduce((acc, it) => acc + estimateItemHeight(it), 0)
    const unusedPage1H = Math.max(0, PAGE_1_CAPACITY - page1H - (lastIdx === 0 ? closingMoneyH : 0))
    return {
      name: `D-terms-detached-${split.map((p) => p.length).join('-')}`,
      valid,
      rejectionReason: valid
        ? ''
        : closingTermsH === 0
          ? 'no exclusions or signature'
          : wholeClosingFits
            ? 'whole closing block fits (C is better)'
            : `lastPage(${Math.round(lastPageH)}) + money(${Math.round(closingMoneyH)}) > cap(${lastPageCap})`,
      pages: (valid ? split : [[]]) as PdfItem[][],
      summaryDetached: false,
      termsDetached: true,
      compact: false,
      score: valid ? split.length * 1000 + 30 + unusedPage1H * 0.1 : Infinity,
    }
  })()

  const layoutCandidates = [
    { ...cA, termsDetached: false },
    { ...cAC, termsDetached: false },
    { ...cC, termsDetached: false },
    { ...cB, termsDetached: false },
    cD,
  ]
  const selectedLayout = layoutCandidates.reduce((best, c) => (c.score < best.score ? c : best))

  // Dev-mode: layout candidate diagnostics (stripped in production)
  if (process.env.NODE_ENV !== 'production') {
    console.log('[pdf-layout-candidates]', {
      quoteNumber: quote.quote_number,
      candidates: layoutCandidates.map((c) => ({
        name: c.name,
        valid: c.valid,
        score: isFinite(c.score) ? Math.round(c.score * 10) / 10 : 'Infinity',
        pageCount: c.valid ? c.pages.length + (c.summaryDetached || c.termsDetached ? 1 : 0) : 0,
        pages: c.valid
          ? c.pages.map((p, i) => {
              const usedH = p.reduce((acc, it) => acc + estimateItemHeight(it), 0)
              const availH = i === 0 ? PAGE_1_CAPACITY : CONT_PAGE_ITEMS_BUDGET
              return {
                type: i === 0 ? 'page1' : `page${i + 1}`,
                itemNumbers: p.map((it) => it.item_number),
                usedHeight: Math.round(usedH),
                availableHeight: availH,
                unusedHeight: Math.round(availH - usedH),
                hasSummary: !c.summaryDetached && i === c.pages.length - 1,
                termsOnClosingPage: c.termsDetached,
                isSummaryOnly: c.summaryDetached,
              }
            })
          : [],
        rejectionReason: c.rejectionReason,
      })),
      selected: selectedLayout.name,
      allItemsH: Math.round(allItemsH),
      closingBlockH: Math.round(closingBlockH),
      compactClosingBlockH: Math.round(compactClosingBlockH),
      PAGE_1_CAPACITY,
      CLOSING_SAFETY_MARGIN,
      FIRST_PAGE_ITEMS_BUDGET,
    })
  }

  const itemPages = selectedLayout.pages
  const summaryDetached = selectedLayout.summaryDetached
  const summaryCompact = selectedLayout.compact
  const termsDetached = selectedLayout.termsDetached

  const itemPageOffsets = itemPages.map((_, i) =>
    itemPages.slice(0, i).reduce((acc, p) => acc + p.length, 0)
  )

  // Wide description column used when price columns are hidden (overall pricing mode)
  const colDescWide = [s.colDesc, { width: '78%' }]

  // Shared table header JSX — used in both the main table and the continuation pages
  const tableHeaderRow = (
    <View style={s.tableHeader}>
      {!isOverallMode && <View style={s.colTotal}><Text style={[s.thText, { textAlign: 'left' }]}>{'סה״כ'}</Text></View>}
      {!isOverallMode && <View style={s.colPrice}><Text style={[s.thText, { textAlign: 'left' }]}>{'מחיר יח׳'}</Text></View>}
      <View style={s.colQty}><Text style={[s.thText, { textAlign: 'left' }]}>{'כמות'}</Text></View>
      <View style={s.colUnit}><Text style={s.thText}>{'יח׳'}</Text></View>
      <View style={isOverallMode ? colDescWide : s.colDesc}><Text style={s.thText}>{'תיאור עבודה'}</Text></View>
      <View style={[s.colNum, { alignItems: 'center' }]}><Text style={s.thText}>{'מס׳'}</Text></View>
    </View>
  )

  // Item row renderer — display-only; does not affect any financial calculations
  const renderItemRow = (item: PdfItem, idx: number) => {
    const lineTotal = item.quantity * item.unit_price
    const isAlt = idx % 2 === 1
    const isOptional = item.is_optional ?? false
    const pdfImages = item.images.filter((img) => img.include_in_pdf && img.signedUrl)

    if (process.env.NODE_ENV !== 'production') {
      console.log(`[pdf-debug] render item ${item.item_number}: images_rendered=${pdfImages.length}`)
    }

    return (
      // Outer wrapper can split across pages — allows image grids to flow to next page
      // without clipping when an item has many images.
      <View key={item.item_number} style={s.itemWrapper}>
        {/* Keep description row + notes together; never orphan a price row without its description */}
        <View wrap={false}>
          <View style={[s.tableRow, isAlt ? s.tableRowAlt : {}, isOptional ? s.tableRowOptional : {}]}>
            {!isOverallMode && <View style={s.colTotal}><Text style={s.tdNum}>{fmtCurrency(lineTotal)}</Text></View>}
            {!isOverallMode && <View style={s.colPrice}><Text style={s.tdNum}>{fmtCurrency(item.unit_price)}</Text></View>}
            <View style={s.colQty}><Text style={s.tdNum}>{item.quantity}</Text></View>
            <View style={s.colUnit}><Text style={s.tdText}>{stripBidiControlChars(item.unit ?? '')}</Text></View>
            <View style={isOverallMode ? colDescWide : s.colDesc}>
              {isOptional && <Text style={s.optionalLabel}>{'אופציה — לא כלול בסה״כ'}</Text>}
              {renderDescriptionBlock(item.description, s.tdText)}
            </View>
            <View style={[s.colNum, { alignItems: 'center' }]}><Text style={s.tdText}>{item.item_number}</Text></View>
          </View>
          {item.notes ? (
            <View style={s.notesRow}>
              {renderNoteLines(item.notes, s.notesText)}
            </View>
          ) : null}
        </View>
        {/* Images rendered outside wrap={false} so they can flow across pages */}
        {pdfImages.length > 0 && (
          <View style={s.imageGrid}>
            {pdfImages.map((img, i) => (
              <Image key={i} src={img.signedUrl} style={s.itemImage} />
            ))}
          </View>
        )}
      </View>
    )
  }

  // Summary + payment terms side-by-side + exclusions + signature.
  // Rendered only on the last page. compact=true tightens vertical gaps by ~20pt
  // to help borderline quotes fit on a single page.
  // Split into the money part (totals, payment terms) and the terms part
  // (exclusions, signature) so layout D can put the terms on a closing page.
  const renderSummaryBlock = (compact = false) => (
    <View wrap={false}>
      {renderMoneyPart(compact)}
      {renderTermsPart(compact)}
    </View>
  )

  const renderMoneyPart = (compact = false) => (
    <>
      <View style={{ flexDirection: 'row', gap: 12, marginBottom: compact ? 2 : 6, alignItems: 'flex-start' }}>
        <View style={s.summaryBox}>
          <View style={s.summaryRow}>
            <Text style={s.summaryValue}>{fmtCurrency(subtotal)}</Text>
            <Text style={s.summaryLabel}>
              {isOverallMode
                ? 'מחיר כולל להצעה'
                : (adjResult.adjustments.length > 0 ? 'סה״כ לפני הנחות/תוספות' : 'סה״כ לפני מע״מ')}
            </Text>
          </View>
          {adjResult.adjustments.map((adj) => (
            <View key={adj.id} style={s.summaryRow}>
              <Text style={[s.summaryValue, { color: adj.type === 'addition' ? '#16a34a' : '#dc2626' }]}>
                {adj.type === 'addition' ? '+' : '-'}{fmtCurrency(adj.amount)}
              </Text>
              <Text style={s.summaryLabel}>{adjustmentDisplayLabel(adj)}</Text>
            </View>
          ))}
          {adjResult.adjustments.length > 0 && (
            <View style={s.summaryRow}>
              <Text style={s.summaryValue}>{fmtCurrency(adjustedSubtotal)}</Text>
              <Text style={s.summaryLabel}>{'סה״כ לאחר הנחות/תוספות'}</Text>
            </View>
          )}
          <View style={s.summaryRow}>
            <Text style={s.summaryValue}>{fmtCurrency(vatAmount)}</Text>
            <Text style={s.summaryLabel}>{'מע״מ'} {quote.vat_percentage}%</Text>
          </View>
          <View style={s.summaryTotalRow}>
            <Text style={s.summaryTotalValue}>{fmtCurrency(total)}</Text>
            <Text style={s.summaryTotalLabel}>
              {hasOptional
                ? (quote.vat_percentage > 0 ? 'סה״כ לביצוע, כולל מע״מ' : 'סה״כ לביצוע')
                : (quote.vat_percentage > 0 ? 'סה״כ כולל מע״מ' : 'סה״כ')}
            </Text>
          </View>
          {hasOptional && optionalSubtotal > 0 && (
            <>
              <View style={s.optionalInfoRow}>
                <Text style={s.optionalInfoValue}>{fmtCurrency(optionalSubtotal)}</Text>
                <Text style={s.optionalInfoLabel}>{'סעיפי אופציה — לא כלול בסה״כ'}</Text>
              </View>
              <View style={s.grandTotalOptionsRow}>
                <Text style={s.grandTotalOptionsValue}>{fmtCurrency(grandTotalIncludingOptions)}</Text>
                <Text style={s.grandTotalOptionsLabel}>{'סה״כ כולל אופציות, ככל שיאושרו'}</Text>
              </View>
            </>
          )}
        </View>
        {quote.payment_terms ? (
          <View style={{ flex: 1, paddingTop: 2 }}>
            <Text style={s.termLabel}>{'תנאי תשלום'}</Text>
            <Text style={s.termValue}>{fixRtlText(quote.payment_terms)}</Text>
          </View>
        ) : null}
      </View>
      {hasOptional && (
        <View style={s.optionalFootnote}>
          <Text style={s.optionalFootnoteText}>
            {fixRtlText('סעיפי אופציה אינם כלולים בסה״כ לביצוע ויבוצעו רק לאחר אישור מפורש של המזמין.')}
          </Text>
        </View>
      )}
    </>
  )

  const renderTermsPart = (compact = false) => (
    <>
      {quote.exclusions ? (
        <View style={{ borderTopWidth: 1, borderTopColor: GRAY_MID, paddingTop: compact ? 2 : 5, marginTop: compact ? 1 : 4, marginBottom: compact ? 2 : 6 }}>
          <Text style={s.termLabel}>{'החרגות / הערות'}</Text>
          <Text style={s.termValue}>{fixRtlText(quote.exclusions)}</Text>
        </View>
      ) : null}
      {creator && quote.status !== 'draft' ? (
        <View style={[s.signatureSection, compact ? { paddingTop: 4, marginBottom: 3 } : {}]}>
          <Text style={s.signatureGreeting}>{'בברכה,‏'}</Text>
          <Text style={s.signatureName}>
            {creator.full_name}
            {creator.job_title ? ` - ${creator.job_title}` : ''}
          </Text>
          <Text style={s.signatureCompany}>{company.company_name}</Text>
          {creator.signature_url ? (
            <Image src={creator.signature_url} style={s.signatureImage} />
          ) : null}
        </View>
      ) : null}
    </>
  )

  const hasSignatureBlock = !!(creator && quote.status !== 'draft')
  const termsHintText = quote.exclusions && hasSignatureBlock
    ? 'החרגות וחתימה בעמוד הבא'
    : quote.exclusions ? 'החרגות בעמוד הבא' : 'חתימה בעמוד הבא'

  // Last items page: whole closing block, or only the money part when the terms
  // go to a closing page (layout D)
  const renderLastPageClosing = () =>
    termsDetached ? (
      <View wrap={false}>
        {renderMoneyPart()}
        <View style={s.continuationHint}>
          <Text style={s.continuationHintText}>{termsHintText}</Text>
        </View>
      </View>
    ) : (
      renderSummaryBlock(summaryCompact)
    )

  // ── Shared per-page elements ───────────────────────────────────────────────
  // Footer — position:absolute places it at bottom of each Page automatically.
  // `fixed` ensures it appears on any overflow pages within that Page element.
  const renderFooter = () => (
    <View style={s.footer} fixed>
      <View style={s.footerLine} />
      <View style={s.footerRow}>
        <Text
          style={s.footerPageNum}
          render={({ pageNumber, totalPages }) =>
            `עמוד ${pageNumber} מתוך ${totalPages}`
          }
        />
      </View>
      {company.footer_text ? (
        <View style={s.footerCompanyRow}>
          <Text style={s.footerText}>{company.footer_text}</Text>
        </View>
      ) : null}
    </View>
  )

  // Draft watermark — fixed so it appears even if a Page overflows
  const renderWatermark = () =>
    quote.status === 'draft' ? (
      <View style={s.watermarkContainer} fixed>
        <View style={s.watermarkInner}>
          <Text style={s.watermarkText}>{'טיוטה'}</Text>
        </View>
      </View>
    ) : null

  // Compact continuation header — placed directly in the Page (no s.body wrapper),
  // so we override the marginHorizontal:-28 that was only needed when inside s.body.
  const renderContinuationHeader = () => (
    <>
      <View style={[s.continuationBand, { marginHorizontal: 0 }]}>
        <View style={s.continuationBandLeft}>
          <Text style={s.continuationQuoteTitle}>{'הצעת מחיר'}</Text>
          <Text style={s.continuationQuoteNum}>{`${quote.quote_number ?? '—'}  ·  ${formatRevisionNumber(quote.revision_number)}`}</Text>
        </View>
        <View style={s.continuationBandRight}>
          <Text style={s.continuationCompanyName}>{company.company_name}</Text>
          <Image src={effectiveLogo} style={s.logoSmall} />
        </View>
      </View>
      <View style={[s.continuationOrangeLine, { marginHorizontal: 0 }]} />
    </>
  )

  return (
    <Document>

      {/* ── Page 1: full header + client card + first item chunk ── */}
      <Page size="A4" style={s.page}>
        <View style={s.topBand}>
          <View style={s.topBandLeft}>
            <Text style={s.companyName}>{company.company_name}</Text>
            {company.company_id_number ? (
              <Text style={s.companyDetail}>{'ח.פ: '}{company.company_id_number}</Text>
            ) : null}
            {company.address ? (
              <Text style={s.companyDetail}>{company.address}</Text>
            ) : null}
            {company.phone ? (
              <Text style={s.companyDetail}>{company.phone}</Text>
            ) : null}
            {company.email ? (
              <Text style={s.companyDetail}>{company.email}</Text>
            ) : null}
          </View>
          <View style={{ alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', marginRight: -18 }}>
            <Image src={effectiveLogo} style={s.logo} />
          </View>
        </View>

        <View style={s.orangeLine} />

        <View style={s.titleBar}>
          <View style={s.quoteMeta}>
            <Text style={s.quoteNumber}>{`${quote.quote_number ?? '—'}  ·  ${formatRevisionNumber(quote.revision_number)}`}</Text>
            {quote.valid_until ? (
              <Text style={s.quoteDateText}>{'בתוקף עד '}{fmtDate(quote.valid_until)}</Text>
            ) : null}
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={s.quoteTitle}>{'הצעת מחיר'}</Text>
            <Text style={[s.quoteDateText, { marginTop: 2 }]}>
              {'תאריך ההצעה: '}{fmtDate(quote.quote_date)}
            </Text>
            {quote.quote_pricing_type ? (
              <View style={{
                marginTop: 4,
                backgroundColor: '#FFF4E6',
                borderWidth: 1,
                borderColor: '#F5C38A',
                borderRadius: 4,
                paddingHorizontal: 6,
                paddingVertical: 2,
              }}>
                <Text style={{
                  fontSize: 9,
                  fontWeight: 'bold' as never,
                  color: '#B45309',
                }}>
                  {PRICING_TYPE_LABELS[quote.quote_pricing_type] ?? quote.quote_pricing_type}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        <View style={s.body}>
          <View style={[s.sectionCard, portraitImage ? s.clientCardRow : {}]}>
            {portraitImage && projectImageUrl ? (
              <View style={s.projectImageSide}>
                <Image
                  src={projectImageUrl}
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  style={[s.projectImageSideImg, { objectFit: (projectImageFit ?? 'cover') as any }]}
                />
                {projectImageCaption ? (
                  <Text style={s.projectImageSideCaption}>{stripBidiControlChars(projectImageCaption)}</Text>
                ) : null}
              </View>
            ) : null}
            <View style={portraitImage ? { flex: 1 } : {}}>
            <SectionTitle>{'פרטי לקוח'}</SectionTitle>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={{ flex: 1, gap: 4 }}>
                {quote.client_address ? (
                  <View>
                    <Text style={s.fieldLabel}>{'כתובת העבודה'}</Text>
                    <Text style={s.fieldValue}>{stripBidiControlChars(quote.client_address)}</Text>
                  </View>
                ) : null}
                {quote.project_description ? (
                  <View>
                    <Text style={s.fieldLabel}>{'תיאור הפרויקט'}</Text>
                    <Text style={[s.fieldValue, { fontWeight: 'normal' as never }]}>
                      {fixRtlText(quote.project_description)}
                    </Text>
                  </View>
                ) : null}
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <View>
                  <Text style={s.fieldLabel}>{'לכבוד'}</Text>
                  <Text style={[s.fieldValue, { fontSize: 10 }]}>{stripBidiControlChars(quote.client_name) || '—'}</Text>
                </View>
                {quote.client_contact ? (
                  <View>
                    <Text style={s.fieldLabel}>{'איש קשר'}</Text>
                    <Text style={s.fieldValue}>{stripBidiControlChars(quote.client_contact)}</Text>
                  </View>
                ) : null}
              </View>
            </View>
            </View>
          </View>

          {projectImageUrl && !portraitImage && (
            <View style={s.projectImageBlock}>
              <SectionTitle>{'תמונת פרויקט'}</SectionTitle>
              <View style={s.projectImageInner}>
                <Image
                  src={projectImageUrl}
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  style={[s.projectImageImg, { objectFit: (projectImageFit ?? 'cover') as any }]}
                />
                {projectImageCaption ? (
                  <Text style={s.projectImageCaption}>{stripBidiControlChars(projectImageCaption)}</Text>
                ) : null}
              </View>
            </View>
          )}

          <View style={s.tableContainer}>
            {tableHeaderRow}
            {itemPages[0].map((item, idx) => renderItemRow(item, itemPageOffsets[0] + idx))}
          </View>

          {itemPages.length > 1 && (
            <View style={s.continuationHint} wrap={false}>
              <Text style={s.continuationHintText}>{'המשך סעיפים בעמוד הבא'}</Text>
            </View>
          )}

          {itemPages.length === 1 && !summaryDetached && renderLastPageClosing()}
        </View>

        {renderWatermark()}
        {renderFooter()}
      </Page>

      {/* ── Continuation pages — each chunk gets its own real <Page> ──────────
          Previously <View break> inside a single Page was used, which let react-pdf's
          natural flow push items past the break point before the continuation header
          rendered. Using separate <Page> elements guarantees the header is always the
          first content on every continuation page. */}
      {itemPages.slice(1).map((pageItems, pi) => {
        const isLastPage = pi === itemPages.length - 2
        return (
          <Page key={pi} size="A4" style={s.page}>
            {renderContinuationHeader()}

            {/* Same horizontal padding as s.body */}
            <View style={{ paddingHorizontal: 28 }}>
              <Text style={s.continuationLabel}>{'המשך טבלת סעיפים‏'}</Text>
              <View style={s.tableContainer}>
                {tableHeaderRow}
                {pageItems.map((item, idx) => renderItemRow(item, itemPageOffsets[pi + 1] + idx))}
              </View>
              {!isLastPage && (
                <View style={s.continuationHint} wrap={false}>
                  <Text style={s.continuationHintText}>{'המשך סעיפים בעמוד הבא'}</Text>
                </View>
              )}
              {isLastPage && !summaryDetached && renderLastPageClosing()}
            </View>

            {renderWatermark()}
            {renderFooter()}
          </Page>
        )
      })}

      {/* Terms page (layout D): exclusions + signature after the totals page */}
      {termsDetached && (
        <Page size="A4" style={s.page}>
          {renderContinuationHeader()}
          <View style={{ paddingHorizontal: 28 }}>
            <Text style={s.continuationLabel}>{'המשך הצעת המחיר‏'}</Text>
            <View wrap={false}>{renderTermsPart()}</View>
          </View>
          {renderWatermark()}
          {renderFooter()}
        </Page>
      )}

      {/* Closing page: shown when the closing block doesn't fit on the last items page */}
      {summaryDetached && (
        <Page size="A4" style={s.page}>
          {renderContinuationHeader()}
          <View style={{ paddingHorizontal: 28 }}>
            <Text style={s.continuationLabel}>{'סיכום ההצעה'}</Text>
            {renderSummaryBlock()}
          </View>
          {renderWatermark()}
          {renderFooter()}
        </Page>
      )}

    </Document>
  )
}
