export const dynamic = 'force-dynamic'

import { notFound, redirect } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { PdfShareButton } from '@/components/PdfShareButton'
import { buildWorkScope } from '@/lib/workScope'
import { documentApiUrl } from '@/lib/share/shareQuotePdf'

interface Props {
  params: Promise<{ id: string }>
}

// Preview + share of the "תכולת עבודה" document, with an on-screen list of the
// texts that were changed so the user can check them before sending.
export default async function WorkScopePage({ params }: Props) {
  const { id } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: quote } = await supabase
    .from('quotes')
    .select('quote_number, client_name, client_address, client_contact, project_description, exclusions, project_image_caption, quote_items(item_number, description, unit, quantity, notes, is_optional)')
    .eq('id', id)
    .single()
  if (!quote) notFound()

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { changes } = buildWorkScope(quote as any)
  const { quote_number, client_name } = quote as unknown as { quote_number: string | null; client_name: string }
  const pdfUrl = documentApiUrl(id, 'work-scope')

  return (
    <div className="min-h-screen bg-gray-100" dir="rtl">
      <div className="bg-white border-b border-gray-100 px-4 py-3 flex flex-wrap items-center gap-3">
        <Link href={`/quotes/${id}`} className="text-sm font-medium text-gray-600 active:text-gray-900 whitespace-nowrap">
          › חזרה להצעה
        </Link>
        <span className="text-sm font-semibold text-gray-900 truncate flex-1 text-center">
          תכולת עבודה{client_name ? ` — ${client_name}` : ''}
        </span>
        <div className="flex items-center gap-2 shrink-0">
          <a href={pdfUrl} download
            className="px-3 py-2 rounded-xl border border-gray-200 bg-white text-gray-700 text-sm font-semibold active:bg-gray-50 whitespace-nowrap">
            הורד
          </a>
          <PdfShareButton quoteId={id} quoteNumber={quote_number} companyName="" clientName={client_name} doc="work-scope" />
        </div>
      </div>

      <div className="p-3 md:p-6 max-w-5xl mx-auto space-y-3">
        {changes.length > 0 && (
          <details className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-900">
            <summary className="cursor-pointer font-medium">
              {changes.length === 1 ? 'טקסט אחד הותאם' : `${changes.length} טקסטים הותאמו`} למסמך הזה — כדאי לעבור עליהם לפני השליחה
            </summary>
            <p className="text-xs mt-2 text-amber-800">הרשימה מופיעה רק כאן במסך, לא בקובץ. ההצעה עצמה לא השתנתה.</p>
            <ul className="mt-2 space-y-3">
              {changes.map((c, i) => (
                <li key={i} className="bg-white rounded-lg border border-amber-100 p-3 text-xs text-gray-700">
                  <p className="font-semibold text-gray-900 mb-1">{c.where}</p>
                  <p className="whitespace-pre-line"><span className="text-gray-400">בהצעה: </span>{c.before}</p>
                  <p className="whitespace-pre-line mt-1"><span className="text-gray-400">במסמך: </span>{c.after || 'לא מופיע'}</p>
                </li>
              ))}
            </ul>
          </details>
        )}

        <iframe src={pdfUrl} title="תכולת עבודה"
          className="w-full rounded-xl shadow-sm border border-gray-200 bg-white" style={{ height: '78vh' }} />
        <div className="text-center">
          <a href={pdfUrl} target="_blank" rel="noopener noreferrer" className="text-sm text-gray-400 underline">
            לא ניתן לצפות? פתח את המסמך בחלון נפרד
          </a>
        </div>
      </div>
    </div>
  )
}
