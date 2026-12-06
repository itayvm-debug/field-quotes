// Hebrew error responses for API routes. The UI shows `error` as-is, so it
// must always be a Hebrew sentence for the user — never a raw English DB/auth
// message. Technical details go to app_errors (/admin/errors) instead.
import { NextResponse } from 'next/server'
import { logServerError, type ErrorLogInfo } from '@/lib/errorLog'

export const API_MESSAGES = {
  unauthorized: 'פג תוקף ההתחברות. יש להתחבר מחדש למערכת.',
  forbidden: 'אין לך הרשאה לבצע פעולה זו.',
  notFound: 'הפריט המבוקש לא נמצא.',
  quoteNotFound: 'ההצעה לא נמצאה.',
  badRequest: 'הבקשה אינה תקינה.',
  server: 'אירעה שגיאה בשרת. התקלה נרשמה במערכת — נסה שוב בעוד רגע.',
} as const

export function apiError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status })
}

// 500 with a Hebrew message; the real error is logged for the admin.
export async function apiServerError(err: unknown, info: ErrorLogInfo = {}, message: string = API_MESSAGES.server) {
  await logServerError(err, info)
  return NextResponse.json({ error: message }, { status: 500 })
}

// For routes a browser opens directly (PDF / Excel links): a small Hebrew page
// instead of raw JSON.
export function htmlErrorPage(message: string, status: number) {
  const safe = message.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string)
  const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>שגיאה</title></head>
<body style="font-family:system-ui,Arial,sans-serif;background:#f9fafb;margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:16px">
<div style="background:#fff;border:1px solid #eee;border-radius:16px;padding:24px;max-width:360px;text-align:center">
<p style="margin:0 0 16px;color:#111;font-size:16px">${safe}</p>
<a href="/dashboard" style="color:#ea580c;font-size:14px">חזרה לרשימת ההצעות</a></div></body></html>`
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } })
}

// Supabase auth-admin errors (create user / reset password) → Hebrew.
export function authAdminMessage(raw: string | null | undefined): string | null {
  const m = (raw ?? '').toLowerCase()
  if (/already (been )?registered|already exists|duplicate/.test(m)) return 'שם המשתמש או האימייל כבר קיימים במערכת.'
  if (/different from the old/.test(m)) return 'הסיסמה החדשה חייבת להיות שונה מהסיסמה הקודמת.'
  if (/password/.test(m) && /(weak|short|at least|characters)/.test(m)) return 'הסיסמה אינה עומדת בדרישות (לפחות 6 תווים).'
  if (/invalid.*email|email.*invalid/.test(m)) return 'כתובת האימייל אינה תקינה.'
  return null
}
