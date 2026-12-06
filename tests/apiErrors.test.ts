import { describe, it, expect } from 'vitest'
import { API_MESSAGES, apiError, authAdminMessage, htmlErrorPage } from '@/lib/apiErrors'

const HEBREW = /[֐-׿]/

describe('API error messages', () => {
  it('every standard message is Hebrew', () => {
    for (const m of Object.values(API_MESSAGES)) expect(m).toMatch(HEBREW)
  })

  it('apiError returns { error } with the status', async () => {
    const res = apiError(API_MESSAGES.forbidden, 403)
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: API_MESSAGES.forbidden })
  })

  it('maps known Supabase auth-admin errors to Hebrew', () => {
    expect(authAdminMessage('A user with this email address has already been registered')).toMatch(/כבר קיימים/)
    expect(authAdminMessage('New password should be different from the old password.')).toMatch(/שונה/)
    expect(authAdminMessage('Password should be at least 6 characters.')).toMatch(/6 תווים/)
    expect(authAdminMessage('Unable to validate email address: invalid format')).toMatch(/אימייל/)
    expect(authAdminMessage('Database error creating new user')).toBeNull() // unknown → generic + logged
  })

  it('htmlErrorPage is a Hebrew RTL page and escapes the message', async () => {
    const res = htmlErrorPage('<script>x</script> שגיאה', 500)
    expect(res.status).toBe(500)
    expect(res.headers.get('content-type')).toContain('text/html')
    const html = await res.text()
    expect(html).toContain('dir="rtl"')
    expect(html).toContain('&lt;script&gt;')
    expect(html).not.toContain('<script>')
  })
})
