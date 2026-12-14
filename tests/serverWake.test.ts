import { describe, it, expect, vi } from 'vitest'
import { retryWhileWaking } from '@/lib/serverWake'

// Fake clock: sleeping just moves time forward
function clock() {
  let t = 0
  return { now: () => t, sleep: async (ms: number) => { t += ms } }
}
const shouldRetry = (r: string) => r === 'down'

describe('retryWhileWaking', () => {
  it('signs in by itself once the sleeping server is up', async () => {
    const results = ['down', 'down', 'down', 'ok']
    const attempt = vi.fn(async () => results.shift()!)
    const onWaiting = vi.fn()
    expect(await retryWhileWaking(attempt, { shouldRetry, onWaiting, ...clock() })).toBe('ok')
    expect(attempt).toHaveBeenCalledTimes(4)
    expect(onWaiting).toHaveBeenCalledTimes(1)
  })

  it('never repeats an attempt the server answered (e.g. wrong password)', async () => {
    const attempt = vi.fn(async () => 'wrong-password')
    const onWaiting = vi.fn()
    await retryWhileWaking(attempt, { shouldRetry, onWaiting, ...clock() })
    expect(attempt).toHaveBeenCalledTimes(1)
    expect(onWaiting).not.toHaveBeenCalled()
  })

  it('gives up after the time limit in a real outage', async () => {
    const c = clock()
    expect(await retryWhileWaking(async () => 'down', { shouldRetry, maxMs: 20_000, intervalMs: 4_000, ...c })).toBe('down')
    expect(c.now()).toBe(20_000)
  })

  it('does not wait when the device is offline', async () => {
    const attempt = vi.fn(async () => 'down')
    await retryWhileWaking(attempt, { shouldRetry, shouldStop: () => true, ...clock() })
    expect(attempt).toHaveBeenCalledTimes(1)
  })
})
