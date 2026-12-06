import { NextRequest } from 'next/server'
import React from 'react'
import { renderToBuffer } from '@react-pdf/renderer'
import { createClient } from '@/lib/supabase/server'
import { QuotePDF, resetPdfFonts } from '@/lib/pdf/QuotePDF'
import { logServerError } from '@/lib/errorLog'
import { htmlErrorPage, API_MESSAGES } from '@/lib/apiErrors'
import type { PdfItem, PdfItemImage, PdfCreator } from '@/lib/pdf/QuotePDF'
import { buildQuotePdfFilename } from '@/lib/share/shareQuotePdf'
import { parsePriceAdjustments } from '@/lib/priceAdjustments'
import { prepareProjectImage } from '@/lib/pdf/projectImage'
import type { ImageOrientation } from '@/lib/imageOrientation'

export const dynamic = 'force-dynamic'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return htmlErrorPage(API_MESSAGES.unauthorized, 401)
  }

  // Fetch quote + items + item images
  const { data: quote, error: quoteErr } = await supabase
    .from('quotes')
    .select('*, quote_items(*, item_images(*))')
    .eq('id', id)
    .single()

  if (quoteErr || !quote) {
    return htmlErrorPage(API_MESSAGES.quoteNotFound, 404)
  }

  // Fetch company settings
  const { data: company } = await supabase
    .from('company_settings')
    .select('company_name, company_id_number, address, phone, email, footer_text, logo_storage_path')
    .single()

  // Company logo signed URL
  let logoUrl: string | null = null
  if (company?.logo_storage_path) {
    const { data: urlData } = await supabase.storage
      .from('company-assets')
      .createSignedUrl(company.logo_storage_path, 3600)
    logoUrl = urlData?.signedUrl ?? null
  }

  // Creator profile (for signature section)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const creatorUserId: string | null = (quote as any).user_id ?? null
  let creator: PdfCreator | null = null
  if (creatorUserId) {
    const { data: creatorRaw } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', creatorUserId)
      .single()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cp = creatorRaw as any
    if (cp) {
      let signatureUrl: string | null = null
      if (cp.signature_storage_path) {
        const { data: sigData } = await supabase.storage
          .from('user-signatures')
          .createSignedUrl(cp.signature_storage_path, 3600)
        signatureUrl = sigData?.signedUrl ?? null
      }
      creator = {
        full_name: cp.full_name ?? '',
        job_title: cp.job_title ?? '',
        signature_url: signatureUrl,
      }
    }
  }

  // Project image signed URL + orientation (a portrait photo goes beside the client details)
  let projectImageUrl: string | null = null
  let projectImageOrientation: ImageOrientation = 'landscape'
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const projectImagePath = (quote as any).project_image_path as string | null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const projectImageFit = (((quote as any).project_image_fit ?? 'cover') as 'cover' | 'contain')
  if (projectImagePath) {
    const [{ data: piData }, piFile] = await Promise.all([
      supabase.storage.from('quote-images').createSignedUrl(projectImagePath, 3600),
      supabase.storage.from('quote-images').download(projectImagePath).catch(() => ({ data: null })),
    ])
    projectImageUrl = piData?.signedUrl ?? null
    if (projectImageUrl && piFile?.data) {
      try {
        const prepared = await prepareProjectImage(Buffer.from(await piFile.data.arrayBuffer()), projectImageFit)
        projectImageOrientation = prepared.orientation
        // A letterboxed portrait photo is replaced by its trimmed version
        if (prepared.dataUrl) projectImageUrl = prepared.dataUrl
      } catch (err) {
        console.warn(`[pdf] quoteId=${id} project image orientation check failed:`, err)
      }
    }
  }

  // Build items with signed image URLs
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rawItems: any[] = (quote.quote_items ?? []).sort(
    (a: { item_number: number }, b: { item_number: number }) => a.item_number - b.item_number
  )

  const items: PdfItem[] = await Promise.all(
    rawItems.map(async (item) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rawImages: any[] = item.item_images ?? []
      const images: PdfItemImage[] = await Promise.all(
        rawImages.map(async (img) => {
          let signedUrl = ''
          if (img.include_in_pdf) {
            const { data: urlData } = await supabase.storage
              .from('quote-images')
              .createSignedUrl(img.storage_path, 3600)
            signedUrl = urlData?.signedUrl ?? ''
          }
          return {
            storage_path: img.storage_path,
            signedUrl,
            include_in_pdf: img.include_in_pdf,
          }
        })
      )

      return {
        item_number: item.item_number,
        description: item.description,
        unit: item.unit,
        quantity: parseFloat(item.quantity),
        unit_price: parseFloat(item.unit_price),
        notes: item.notes,
        is_optional: item.is_optional ?? false,
        images,
      }
    })
  )

  // Log only real problems: images marked for the PDF whose signed URL failed
  for (const item of items) {
    const missing = item.images.filter((img) => img.include_in_pdf && !img.signedUrl).length
    if (missing) console.warn(`[pdf] quoteId=${id} item ${item.item_number}: ${missing} image URL(s) missing`)
  }

  try {
    const pdfElement = React.createElement(QuotePDF, {
      quote: {
        quote_number: quote.quote_number,
        status: quote.status,
        client_name: quote.client_name,
        client_address: quote.client_address,
        client_contact: quote.client_contact,
        project_description: quote.project_description,
        quote_date: quote.quote_date,
        valid_until: quote.valid_until,
        payment_terms: quote.payment_terms,
        exclusions: quote.exclusions,
        vat_percentage: parseFloat(String(quote.vat_percentage)),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        price_adjustments: parsePriceAdjustments((quote as any).price_adjustments),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        quote_pricing_type: (quote as any).quote_pricing_type ?? null,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        pricing_mode: ((quote as any).pricing_mode ?? 'items') as 'items' | 'overall',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        manual_total: (quote as any).manual_total as number | null,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        revision_number: ((quote as any).revision_number ?? 0) as number,
      },
      items,
      company: {
        company_name: company?.company_name ?? '',
        company_id_number: company?.company_id_number ?? '',
        address: company?.address ?? '',
        phone: company?.phone ?? '',
        email: company?.email ?? '',
        footer_text: company?.footer_text ?? '',
      },
      logoUrl,
      creator,
      projectImageUrl,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      projectImageCaption: ((quote as any).project_image_caption ?? '') as string,
      projectImageFit,
      projectImageOrientation,
    })

    resetPdfFonts()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const buffer = await renderToBuffer(pdfElement as any)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const disposition = `inline; filename="${buildQuotePdfFilename(quote.quote_number, (quote as any).revision_number ?? 0)}"`

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const blob = new Blob([buffer as any], { type: 'application/pdf' })
    return new Response(blob, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': disposition,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0',
      },
    })
  } catch (err) {
    await logServerError(err, {
      route: `/api/quotes/${id}/pdf`,
      userId: user.id,
      context: { kind: 'pdf-render', quoteNumber: quote.quote_number, items: items.length },
    })
    return htmlErrorPage('הפקת קובץ ה-PDF נכשלה. התקלה נרשמה במערכת — נסה שוב.', 500)
  }
}
