// The free Supabase plan puts the project to sleep after a few days without
// use. The first request wakes it, and for up to about a minute every call
// fails (HTTP 526, which the browser reports as "Failed to fetch" / "Load
// failed"). These helpers keep trying during that time instead of failing.

export const WAKE_MAX_MS = 90_000
export const WAKE_INTERVAL_MS = 4_000

export interface RetryOptions<T> {
  /** true → the server is not up yet, try again */
  shouldRetry: (result: T) => boolean
  /** Called once, before the first wait */
  onWaiting?: () => void
  /** Return true to stop early (device offline, screen closed) */
  shouldStop?: () => boolean
  maxMs?: number
  intervalMs?: number
  sleep?: (ms: number) => Promise<void>
  now?: () => number
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Runs `attempt` until it no longer needs a retry or the time is up; returns the last result. */
export async function retryWhileWaking<T>(attempt: () => Promise<T>, opts: RetryOptions<T>): Promise<T> {
  const { shouldRetry, onWaiting, shouldStop, maxMs = WAKE_MAX_MS, intervalMs = WAKE_INTERVAL_MS } = opts
  const sleep = opts.sleep ?? realSleep
  const now = opts.now ?? Date.now
  const start = now()
  let result = await attempt()
  let notified = false
  while (shouldRetry(result) && !shouldStop?.() && now() - start + intervalMs <= maxMs) {
    if (!notified) { notified = true; onWaiting?.() }
    await sleep(intervalMs)
    if (shouldStop?.()) break
    result = await attempt()
  }
  return result
}

/** Is the sign-in service answering? Sends no user data. */
export async function isAuthServiceUp(): Promise<boolean> {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/health`, {
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY! },
      cache: 'no-store',
    })
    return res.ok
  } catch {
    return false
  }
}
