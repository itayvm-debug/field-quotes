import path from 'path'
import React from 'react'
import { Document, Page, View, Text, Image, StyleSheet } from '@react-pdf/renderer'
import { fixRtlText, stripBidiControlChars, renderDescriptionBlock, renderNoteLines } from './QuotePDF'
import type { WorkScope } from '@/lib/workScope'

// "תכולת עבודה" — a document of its own for the site supervisor. It receives a
// WorkScope (see lib/workScope.ts), which has no price data, so none can be printed.
// Pages flow naturally (no totals to balance), unlike the quote's custom pagination.

const ORANGE = '#E86510'
const BLACK = '#1A1A1A'
const GRAY_LIGHT = '#F5F5F5'
const GRAY_MID = '#EBEBEB'
const GRAY_TEXT = '#666666'

export interface WorkScopePDFProps {
  scope: WorkScope
  /** Signed image URLs by item number */
  itemImages: Record<number, string[]>
  company: { company_name: string; phone: string }
  logoUrl: string | null
  preparedBy: string
  /** 'YYYY-MM-DD' */
  issueDate: string
  projectImageUrl?: string | null
  projectImageOrientation?: 'portrait' | 'landscape'
}

const s = StyleSheet.create({
  page: { fontFamily: 'Heebo', fontSize: 10, color: BLACK, backgroundColor: '#FFFFFF', paddingTop: 20, paddingBottom: 52 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 28, paddingBottom: 8 },
  logo: { height: 50, width: 104, objectFit: 'contain' },
  title: { fontWeight: 'bold', fontSize: 20, textAlign: 'right' },
  subtitle: { fontSize: 9, color: GRAY_TEXT, textAlign: 'right', marginTop: 1 },
  line: { height: 4, backgroundColor: ORANGE, marginBottom: 10 },
  body: { paddingHorizontal: 28 },
  card: { flexDirection: 'row', gap: 12, backgroundColor: GRAY_LIGHT, borderRadius: 4, padding: 10, marginBottom: 10 },
  field: { marginBottom: 5 },
  label: { fontSize: 8, color: GRAY_TEXT, textAlign: 'right' },
  value: { fontSize: 10.5, fontWeight: 'bold', textAlign: 'right' },
  valueText: { fontSize: 10, textAlign: 'right' },
  photoSide: { width: 105, height: 140, objectFit: 'contain' },
  photoWide: { width: '70%', height: 180, objectFit: 'contain', alignSelf: 'center', marginBottom: 4 },
  caption: { fontSize: 8, color: GRAY_TEXT, textAlign: 'center', marginBottom: 8 },
  tableHeader: { flexDirection: 'row', backgroundColor: '#F2F2F2', paddingVertical: 5, paddingHorizontal: 6, borderBottomWidth: 2, borderBottomColor: ORANGE },
  th: { fontWeight: 'bold', fontSize: 9, textAlign: 'right' },
  item: { borderBottomWidth: 1, borderBottomColor: '#C0C0C0' },
  row: { flexDirection: 'row', paddingVertical: 6, paddingHorizontal: 6 },
  td: { fontSize: 10, textAlign: 'right' },
  tdStrong: { fontSize: 10.5, fontWeight: 'bold', textAlign: 'right' },
  colQty: { width: '12%' },
  colUnit: { width: '13%' },
  colDesc: { width: '68%', paddingLeft: 10, paddingRight: 6 },
  colNum: { width: '7%' },
  optional: { fontSize: 8, fontWeight: 'bold', color: '#92400E', textAlign: 'right', marginBottom: 1 },
  notes: { paddingHorizontal: 6, paddingBottom: 6, paddingRight: 44 },
  notesText: { fontSize: 9, color: GRAY_TEXT, textAlign: 'right' },
  images: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 6, paddingHorizontal: 6, paddingBottom: 8 },
  image: { width: 124, height: 93, objectFit: 'contain', backgroundColor: GRAY_LIGHT },
  remarks: { marginTop: 12 },
  remarksTitle: { fontSize: 10.5, fontWeight: 'bold', color: ORANGE, textAlign: 'right', marginBottom: 3 },
  footer: { position: 'absolute', bottom: 0, left: 0, right: 0, borderTopWidth: 3, borderTopColor: ORANGE, backgroundColor: GRAY_LIGHT, paddingVertical: 6, alignItems: 'center' },
  footerText: { fontSize: 8, color: GRAY_TEXT, textAlign: 'center' },
  divider: { borderTopWidth: 1, borderTopColor: GRAY_MID, paddingTop: 8 },
})

const fmtDate = (iso: string) => iso.split('-').reverse().join('.')

function Field({ label, value, plain = false }: { label: string; value: string; plain?: boolean }) {
  if (!value.trim()) return null
  return (
    <View style={s.field}>
      <Text style={s.label}>{label}</Text>
      <Text style={plain ? s.valueText : s.value}>{fixRtlText(value)}</Text>
    </View>
  )
}

export function WorkScopePDF({
  scope, itemImages, company, logoUrl, preparedBy, issueDate, projectImageUrl, projectImageOrientation,
}: WorkScopePDFProps) {
  const logo = logoUrl ?? path.join(process.cwd(), 'public', 'company-logo.png')
  const sidePhoto = !!projectImageUrl && projectImageOrientation === 'portrait'
  const caption = stripBidiControlChars(scope.image_caption)

  return (
    <Document title="תכולת עבודה" author={company.company_name}>
      <Page size="A4" style={s.page}>
        <View style={s.header}>
          <Image src={logo} style={s.logo} />
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={s.title}>{'תכולת עבודה'}</Text>
            <Text style={s.subtitle}>{company.company_name}</Text>
          </View>
        </View>
        <View style={s.line} />

        <View style={s.body}>
          <View style={s.card}>
            {sidePhoto && projectImageUrl ? (
              <View>
                <Image src={projectImageUrl} style={s.photoSide} />
                {caption ? <Text style={[s.caption, { width: 105, marginTop: 2, marginBottom: 0 }]}>{caption}</Text> : null}
              </View>
            ) : null}
            <View style={{ width: 110 }}>
              <Field label="תאריך הפקה" value={fmtDate(issueDate)} />
              <Field label="מס׳ עבודה" value={scope.number ?? ''} />
              <Field label="הוכן על ידי" value={preparedBy} />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="מזמין העבודה" value={scope.client_name} />
              <Field label="איש קשר" value={scope.client_contact} />
              <Field label="כתובת העבודה" value={scope.client_address} />
              <Field label="תיאור העבודה" value={scope.project_description} plain />
            </View>
          </View>

          {projectImageUrl && !sidePhoto ? (
            <View wrap={false}>
              <Image src={projectImageUrl} style={s.photoWide} />
              {caption ? <Text style={s.caption}>{caption}</Text> : null}
            </View>
          ) : null}

          <View>
            <View style={s.tableHeader} fixed>
              <View style={s.colQty}><Text style={s.th}>{'כמות'}</Text></View>
              <View style={s.colUnit}><Text style={s.th}>{'יחידה'}</Text></View>
              <View style={s.colDesc}><Text style={s.th}>{'תיאור העבודה'}</Text></View>
              <View style={s.colNum}><Text style={s.th}>{'מס׳'}</Text></View>
            </View>
            {scope.items.map((item) => (
              <View key={item.item_number} style={s.item}>
                <View wrap={false}>
                  <View style={s.row}>
                    <View style={s.colQty}><Text style={s.tdStrong}>{item.quantity}</Text></View>
                    <View style={s.colUnit}><Text style={s.td}>{stripBidiControlChars(item.unit)}</Text></View>
                    <View style={s.colDesc}>
                      {item.is_optional ? <Text style={s.optional}>{'אופציה — לביצוע רק לאחר אישור'}</Text> : null}
                      {renderDescriptionBlock(item.description, s.td)}
                    </View>
                    <View style={s.colNum}><Text style={s.td}>{item.item_number}</Text></View>
                  </View>
                  {item.notes ? <View style={s.notes}>{renderNoteLines(item.notes, s.notesText)}</View> : null}
                </View>
                {itemImages[item.item_number]?.length ? (
                  <View style={s.images}>
                    {itemImages[item.item_number].map((src, i) => <Image key={i} src={src} style={s.image} />)}
                  </View>
                ) : null}
              </View>
            ))}
          </View>

          {scope.remarks ? (
            <View style={[s.remarks, s.divider]}>
              <Text style={s.remarksTitle} minPresenceAhead={30}>{'הערות והחרגות'}</Text>
              <Text style={s.td}>{fixRtlText(scope.remarks)}</Text>
            </View>
          ) : null}
        </View>

        <View style={s.footer} fixed>
          <Text style={s.footerText} render={({ pageNumber, totalPages }) => `עמוד ${pageNumber} מתוך ${totalPages}`} />
          <Text style={s.footerText}>{[company.company_name, company.phone].filter(Boolean).join(' | ')}</Text>
        </View>
      </Page>
    </Document>
  )
}
