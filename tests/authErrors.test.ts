import { describe, it, expect } from 'vitest'
import { classifyLoginError, LOGIN_MESSAGES } from '@/lib/authErrors'

describe('classifyLoginError', () => {
  it('wrong username/password', () => {
    expect(classifyLoginError({ message: 'Invalid login credentials', status: 400 })).toBe('credentials')
    expect(classifyLoginError({ code: 'invalid_credentials', status: 400 })).toBe('credentials')
  })

  it('auth service unreachable (what users saw as "Failed to fetch")', () => {
    expect(classifyLoginError({ name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 })).toBe('unavailable')
    expect(classifyLoginError({ message: 'Failed to fetch' })).toBe('unavailable')
    expect(classifyLoginError({ message: 'Load failed' })).toBe('unavailable') // Safari / iPhone
    expect(classifyLoginError({ message: 'NetworkError when attempting to fetch resource.' })).toBe('unavailable') // Firefox
  })

  it('Supabase-side 5xx (e.g. 526)', () => {
    expect(classifyLoginError({ message: 'unexpected', status: 526 })).toBe('unavailable')
    expect(classifyLoginError({ message: 'x', status: 503 })).toBe('unavailable')
  })

  it('anything else gets a generic Hebrew message, never raw English', () => {
    const kind = classifyLoginError({ message: 'Email not confirmed', status: 400 })
    expect(kind).toBe('other')
    expect(LOGIN_MESSAGES[kind]).toMatch(/[֐-׿]/)
    expect(classifyLoginError(null)).toBe('other')
  })
})
