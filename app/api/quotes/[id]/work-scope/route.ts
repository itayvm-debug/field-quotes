import { NextRequest } from 'next/server'
import React from 'react'
import { renderToBuffer } from '@react-pdf/renderer'
import { createClient } from '@/lib/supabase/server'
import { WorkScopePDF } from '@/lib/pdf/WorkScopePDF'
import { resetPdfFonts } from '@/lib/pdf/fonts'
import { prepareProjectImage } from '@/lib/pdf/projectImage'
import { buildWorkScope } from '@/lib/workScope'
import { buildWorkScopeFilename, inlineDisposition } from '@/lib/share/shareQuotePdf'
import { todayIso } from '@/lib/dates'
import { logServerError } from '@/lib/errorLog'
import { htmlErrorPage, API_MESSAGES } from '@/lib/apiErrors'
import type { ImageOrientation } from '@/lib/imageOrientation'

export const dynamic = 'force-dynamic'

// "תכולת עבודה" PDF for the site supervisor. Prices are not even fetched.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return htmlErrorPage(API_MESSAGES.unauthorized, 401)

  const { data, error } = await supabase
    .from('quotes')
    .select('user_id, quote_number, client_name, client_address, client_contact, project_description, exclusions, project_image_path, project_image_caption, project_image_fit, quote_items(item_number, description, unit, quantity, notes, is_optional, item_images(storage_path, include_in_pdf, display_order))')
    .eq('id', id)
    .single()
  if (error || !data) return htmlErrorPage(API_MESSAGES.quoteNotFound, 404)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const quote = data as any

  try {
    const signed = async (bucket: string, path: string) =>
      (await supabase.storage.from(bucket).createSignedUrl(path, 3600)).data?.signedUrl ?? null

    const [{ data: company }, { data: creator }] = await Promise.all([
      supabase.from('company_settings').select('company_name, phone, logo_storage_path').single(),
      supabase.from('profiles').select('full_name').eq('id', quote.user_id).maybeSingle(),
    ])
    const logoUrl = company?.logo_storage_path ? await signed('company-assets', company.logo_storage_path) : null

    let projectImageUrl: string | null = null
    let projectImageOrientation: ImageOrientation = 'landscape'
    if (quote.project_image_path) {
      const [url, file] = await Promise.all([
        signed('quote-images', quote.project_image_path),
        supabase.storage.from('quote-images').download(quote.project_image_path).catch(() => ({ data: null })),
      ])
      projectImageUrl = url
      if (url && file?.data) {
        try {
          const prepared = await prepareProjectImage(Buffer.from(await file.data.arrayBuffer()), quote.project_image_fit ?? 'cover')
          projectImageOrientation = prepared.orientation
          if (prepared.dataUrl) projectImageUrl = prepared.dataUrl
        } catch (err) {
          console.warn(`[work-scope] quoteId=${id} project image orientation check failed:`, err)
        }
      }
    }

    const itemImages: Record<number, string[]> = {}
    await Promise.all((quote.quote_items ?? []).map(async (item: {
      item_number: number
      item_images?: { storage_path: string; include_in_pdf: boolean; display_order: number }[]
    }) => {
      const urls = await Promise.all(
        (item.item_images ?? [])
          .filter((img) => img.include_in_pdf)
          .sort((a, b) => a.display_order - b.display_order)
          .map((img) => signed('quote-images', img.storage_path)),
      )
      itemImages[item.item_number] = urls.filter((u): u is string => !!u)
    }))

    const element = React.createElement(WorkScopePDF, {
      scope: buildWorkScope(quote).scope,
      itemImages,
      company: { company_name: company?.company_name ?? '', phone: company?.phone ?? '' },
      logoUrl,
      preparedBy: creator?.full_name ?? '',
      issueDate: todayIso(),
      projectImageUrl,
      projectImageOrientation,
    })

    resetPdfFonts()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const buffer = await renderToBuffer(element as any)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return new Response(new Blob([buffer as any], { type: 'application/pdf' }), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': inlineDisposition(buildWorkScopeFilename(quote.quote_number, quote.client_name), 'work-scope.pdf'),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      },
    })
  } catch (err) {
    await logServerError(err, {
      route: `/api/quotes/${id}/work-scope`,
      userId: user.id,
      context: { kind: 'work-scope-render', quoteNumber: quote.quote_number },
    })
    return htmlErrorPage('הפקת מסמך תכולת העבודה נכשלה. התקלה נרשמה במערכת — נסה שוב.', 500)
  }
}
