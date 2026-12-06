import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { apiError, apiServerError, API_MESSAGES } from '@/lib/apiErrors'

export const dynamic = 'force-dynamic'

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: requestId } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return apiError(API_MESSAGES.unauthorized, 401)

  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  if (profile?.role !== 'admin') return apiError(API_MESSAGES.forbidden, 403)

  const body = await req.json()
  const { action, admin_note } = body

  if (action !== 'approve' && action !== 'reject') {
    return apiError(API_MESSAGES.badRequest, 400)
  }

  const adminClient = createAdminClient()

  // Fetch the pending request
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: request, error: fetchErr } = await (adminClient as any)
    .from('payment_update_requests')
    .select('*')
    .eq('id', requestId)
    .eq('request_status', 'pending')
    .single()

  if (fetchErr || !request) {
    return apiError('הבקשה לא נמצאה או שכבר טופלה.', 404)
  }

  const now = new Date().toISOString()

  if (action === 'approve') {
    // Update the quote's payment fields
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const quotePayload: Record<string, any> = {
      payment_status: request.requested_payment_status,
      paid_amount: request.requested_paid_amount,
      overpayment_note: request.requested_overpayment_note ?? '',
    }
    if (request.requested_payment_status === 'closed_partial') {
      quotePayload.closed_payment_note = request.requested_closed_payment_note ?? ''
      quotePayload.payment_closed_by = user.id  // admin who approved, not the requester
    } else {
      quotePayload.closed_payment_note = ''
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error: quoteErr } = await (adminClient as any)
      .from('quotes')
      .update(quotePayload)
      .eq('id', request.quote_id)

    if (quoteErr) return apiServerError(quoteErr, { route: '/api/admin/payment-requests/review', userId: user.id })
  }

  // Update the request status
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error: updateErr } = await (adminClient as any)
    .from('payment_update_requests')
    .update({
      request_status: action === 'approve' ? 'approved' : 'rejected',
      reviewed_by: user.id,
      reviewed_at: now,
      admin_note: (admin_note ?? '').trim(),
    })
    .eq('id', requestId)

  if (updateErr) return apiServerError(updateErr, { route: '/api/admin/payment-requests/review', userId: user.id })

  return NextResponse.json({ success: true })
}
