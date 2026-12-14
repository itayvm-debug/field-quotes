// Server-only: touches the database so the free Supabase project is not put to
// sleep for inactivity (see HANDOFF, "Supabase sleeps when idle"). Read-only.
import { createAdminClient } from '@/lib/supabase/admin'
import { retryWhileWaking } from '@/lib/serverWake'

const TABLES = ['company_settings', 'profiles', 'quotes'] as const

async function queryAll(): Promise<string | null> {
  const admin = createAdminClient()
  for (const table of TABLES) {
    const { error, status } = await admin.from(table).select('id').limit(1)
    if (error) return `${table}: ${status} ${error.message.slice(0, 200)}`
  }
  return null
}

/** Throws when the database still does not answer after the wake-up period. */
export async function keepDatabaseAwake(sleep?: (ms: number) => Promise<void>, now?: () => number): Promise<void> {
  const problem = await retryWhileWaking(queryAll, { shouldRetry: (p) => p !== null, sleep, now })
  if (problem) throw new Error(`keep-awake: database did not answer (${problem})`)
}
