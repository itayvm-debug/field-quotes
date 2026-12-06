import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { apiError, apiServerError, API_MESSAGES } from '@/lib/apiErrors'

export const dynamic = 'force-dynamic'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return apiError(API_MESSAGES.unauthorized, 401)

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: approvals, error } = await (supabase as any)
    .from('quote_approvals')
    .select('*, uploader:uploaded_by(full_name)')
    .eq('quote_id', id)
    .order('created_at', { ascending: false })

  if (error) return apiServerError(error, { route: `/api/quotes/${id}/approvals`, userId: user.id })

  const withUrls = await Promise.all(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (approvals ?? []).map(async (approval: any) => {
      const { data: urlData } = await supabase.storage
        .from('quote-approvals')
        .createSignedUrl(approval.storage_path, 3600)
      return { ...approval, signedUrl: urlData?.signedUrl ?? null }
    })
  )

  return NextResponse.json({ approvals: withUrls })
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: quoteId } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return apiError(API_MESSAGES.unauthorized, 401)

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: quote } = await (supabase as any)
    .from('quotes')
    .select('user_id')
    .eq('id', quoteId)
    .single()

  if (!quote) return apiError(API_MESSAGES.quoteNotFound, 404)

  const formData = await req.formData()
  const file = formData.get('file') as File | null
  const note = (formData.get('note') as string) ?? ''

  if (!file) return apiError('לא נבחר קובץ להעלאה.', 400)

  const ext = file.name.split('.').pop() ?? 'bin'
  const filename = `${crypto.randomUUID()}.${ext}`
  const storagePath = `${quote.user_id}/${quoteId}/${filename}`

  const fileBuffer = await file.arrayBuffer()
  const adminClient = createAdminClient()

  const { error: uploadErr } = await adminClient.storage
    .from('quote-approvals')
    .upload(storagePath, fileBuffer, {
      contentType: file.type || 'application/octet-stream',
      upsert: false,
    })

  if (uploadErr) return apiServerError(uploadErr, { route: `/api/quotes/${quoteId}/approvals`, userId: user.id }, 'העלאת הקובץ נכשלה. התקלה נרשמה במערכת — נסה שוב.')

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: approval, error: dbErr } = await (supabase as any)
    .from('quote_approvals')
    .insert({
      quote_id: quoteId,
      uploaded_by: user.id,
      storage_path: storagePath,
      file_name: file.name,
      file_type: file.type || null,
      note: note.trim(),
    })
    .select()
    .single()

  if (dbErr) {
    await adminClient.storage.from('quote-approvals').remove([storagePath])
    return apiServerError(dbErr, { route: `/api/quotes/${quoteId}/approvals`, userId: user.id })
  }

  return NextResponse.json({ approval })
}
