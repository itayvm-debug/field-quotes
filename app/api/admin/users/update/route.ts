import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { apiError, apiServerError, API_MESSAGES } from '@/lib/apiErrors'

export const dynamic = 'force-dynamic'

const VALID_ROLES = ['user', 'admin', 'manager', 'viewer']

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return apiError(API_MESSAGES.unauthorized, 401)

  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  if (profile?.role !== 'admin') return apiError(API_MESSAGES.forbidden, 403)

  const body = await req.json()
  const { target_user_id, full_name, job_title, role, is_active } = body

  if (!target_user_id) return apiError(API_MESSAGES.badRequest, 400)
  if (role !== undefined && !VALID_ROLES.includes(role)) {
    return apiError('תפקיד לא תקין.', 400)
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const updates: Record<string, any> = {}
  if (full_name !== undefined) updates.full_name = String(full_name).trim()
  if (job_title !== undefined) updates.job_title = String(job_title).trim()
  if (role !== undefined) updates.role = role
  if (is_active !== undefined) updates.is_active = Boolean(is_active)

  if (Object.keys(updates).length === 0) {
    return apiError('לא נשלחו שדות לעדכון.', 400)
  }

  const adminClient = createAdminClient()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error: dbErr } = await (adminClient as any)
    .from('profiles')
    .update(updates)
    .eq('id', target_user_id)

  if (dbErr) return apiServerError(dbErr, { route: '/api/admin/users/update', userId: user.id })
  return NextResponse.json({ success: true })
}
