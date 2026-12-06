import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { apiError, apiServerError, API_MESSAGES } from '@/lib/apiErrors'

export const dynamic = 'force-dynamic'

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; approvalId: string }> }
) {
  const { id: quoteId, approvalId } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return apiError(API_MESSAGES.unauthorized, 401)

  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  if (profile?.role !== 'admin') return apiError(API_MESSAGES.forbidden, 403)

  const adminClient = createAdminClient()

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: approval, error: fetchErr } = await (adminClient as any)
    .from('quote_approvals')
    .select('storage_path')
    .eq('id', approvalId)
    .eq('quote_id', quoteId)
    .single()

  if (fetchErr || !approval) return apiError('האישור לא נמצא.', 404)

  await adminClient.storage.from('quote-approvals').remove([approval.storage_path])

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error: delErr } = await (adminClient as any)
    .from('quote_approvals')
    .delete()
    .eq('id', approvalId)

  if (delErr) return apiServerError(delErr, { route: '/api/quotes/approvals/delete', userId: user.id })

  return NextResponse.json({ success: true })
}
