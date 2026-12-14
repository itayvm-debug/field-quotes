// Turns a Supabase sign-in error into a Hebrew message for the login screen.
// "unavailable" = the auth service could not be reached or failed on its side
// (network drop, Supabase 5xx such as the 526 seen on 2026-12-06) — the
// browser only reports "Failed to fetch" / "Load failed" for those.

export type LoginErrorKind = 'credentials' | 'unavailable' | 'other'

export interface LoginErrorLike {
  message?: string | null
  status?: number | null
  name?: string | null
  code?: string | null
}

const NETWORK_RE = /failed to fetch|load failed|networkerror|network request failed|fetch failed/i

export const LOGIN_MESSAGES: Record<LoginErrorKind, string> = {
  credentials: 'שם המשתמש או הסיסמה שגויים',
  unavailable: 'אין כרגע חיבור לשרת ההתחברות. בדוק את חיבור האינטרנט ונסה שוב בעוד רגע. אם זה נמשך — זו תקלה זמנית אצל ספק השירות.',
  other: 'הכניסה נכשלה. נסה שוב, ואם זה חוזר פנה למנהל המערכת.',
}

/** Shown while the login screen keeps trying by itself (see lib/serverWake.ts). */
export const LOGIN_WAKING_MESSAGE =
  'השרת מתעורר אחרי זמן ללא שימוש. זה יכול לקחת עד דקה וחצי, והכניסה תמשיך לבד — אין צורך ללחוץ שוב.'

export function classifyLoginError(err: LoginErrorLike | null | undefined): LoginErrorKind {
  if (!err) return 'other'
  const message = err.message ?? ''
  if (err.code === 'invalid_credentials' || message.includes('Invalid login credentials')) return 'credentials'
  if (err.name === 'AuthRetryableFetchError' || NETWORK_RE.test(message)) return 'unavailable'
  if (typeof err.status === 'number' && (err.status === 0 || err.status >= 500)) return 'unavailable'
  return 'other'
}
