import { describe, it, expect, vi, beforeEach } from 'vitest'

const limit = vi.fn()
const from = vi.fn((table: string) => { void table; return { select: () => ({ limit }) } })
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from }) }))

import { keepDatabaseAwake } from '@/lib/keepAwake'

function clock() {
  let t = 0
  return { now: () => t, sleep: async (ms: number) => { t += ms } }
}
const ok = { error: null, status: 200 }
const asleep = { error: { message: 'error code: 526' }, status: 526 }

describe('keepDatabaseAwake', () => {
  beforeEach(() => { limit.mockReset(); from.mockClear() })

  it('queries the database and finishes', async () => {
    limit.mockResolvedValue(ok)
    const c = clock()
    await keepDatabaseAwake(c.sleep, c.now)
    expect(from.mock.calls.map(([t]) => t)).toEqual(['company_settings', 'profiles', 'quotes'])
    expect(c.now()).toBe(0)
  })

  it('waits for a sleeping database', async () => {
    limit.mockResolvedValueOnce(asleep).mockResolvedValueOnce(asleep).mockResolvedValue(ok)
    const c = clock()
    await keepDatabaseAwake(c.sleep, c.now)
    expect(c.now()).toBe(8_000)
  })

  it('fails loudly when the database never answers', async () => {
    limit.mockResolvedValue(asleep)
    const c = clock()
    await expect(keepDatabaseAwake(c.sleep, c.now)).rejects.toThrow(/526/)
  })
})
