import { NextRequest, NextResponse } from 'next/server'
import { logServerError } from '@/lib/errorLog'

export const dynamic = 'force-dynamic'

// POST /api/login-issue — records that sign-in could not reach the auth
// service, so it shows on /admin/errors. Called from the login screen, i.e.
// before the user is signed in, so it accepts NO free text and no identity:
// only a fixed kind and an HTTP status. Rate-limited per IP per instance.
const recent = new Map<string, number[]>()
const MAX_PER_10_MIN = 5

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  const now = Date.now()
  const times = (recent.get(ip) ?? []).filter((t) => now - t < 600_000)
  if (times.length >= MAX_PER_10_MIN) return NextResponse.json({ ok: false }, { status: 429 })
  recent.set(ip, [...times, now])
  if (recent.size > 1000) recent.clear()

  let status: number | null = null
  try {
    const body = await req.json()
    if (typeof body?.status === 'number' && Number.isInteger(body.status) && body.status >= 0 && body.status < 1000) {
      status = body.status
    }
  } catch {
    // empty body is fine
  }

  await logServerError(new Error('כניסה למערכת נכשלה: שירות ההתחברות לא זמין'), {
    source: 'client',
    route: '/login',
    context: { kind: 'login-unavailable', status, userAgent: (req.headers.get('user-agent') ?? '').slice(0, 120) },
  })
  return NextResponse.json({ ok: true })
}
