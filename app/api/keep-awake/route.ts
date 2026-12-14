import { handleSchedule } from '@vercel/schedules'
import { keepDatabaseAwake } from '@/lib/keepAwake'
import { logServerError } from '@/lib/errorLog'

export const dynamic = 'force-dynamic'
export const maxDuration = 150 // up to 90 s of waiting for a sleeping database

// Run by Vercel Schedules (vercel.json). The schedule trigger makes this
// function private: it has no public URL.
export const POST = handleSchedule(async (metadata) => {
  try {
    await keepDatabaseAwake()
    console.log(`[keep-awake] ok ${metadata.executionId}`)
  } catch (err) {
    await logServerError(err, { route: '/api/keep-awake', context: { kind: 'keep-awake' } })
    throw err // shows as failed in the schedule's history
  }
})
