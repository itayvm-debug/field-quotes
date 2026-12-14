import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const getUser = vi.fn()
vi.mock('@supabase/ssr', () => ({ createServerClient: () => ({ auth: { getUser } }) }))

import { proxy } from '@/proxy'

const visit = async (path: string) =>
  (await proxy(new NextRequest(`https://example.com${path}`))).headers.get('location')

describe('proxy redirects', () => {
  beforeEach(() => getUser.mockReset())

  it('server asleep → login screen waits and returns by itself', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { name: 'AuthRetryableFetchError', message: '{}', status: 526 } })
    expect(await visit('/quotes/1?x=1')).toBe('https://example.com/login?wait=1')
  })

  it('not signed in → plain login screen', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { name: 'AuthSessionMissingError', message: 'Auth session missing!', status: 400 } })
    expect(await visit('/dashboard')).toBe('https://example.com/login')
  })

  it('signed in → login screen goes to the dashboard', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'u' } }, error: null })
    expect(await visit('/login?wait=1')).toMatch(/^https:\/\/example\.com\/dashboard/)
    expect(await visit('/dashboard')).toBeNull()
  })
})
