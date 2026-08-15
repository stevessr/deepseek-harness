/**
 * Host-local calendar arithmetic for the cost domain: day keys ("YYYY-MM-DD"
 * of the host machine's timezone), the week (Monday start) and month buckets
 * they group into, and the epoch-millisecond start/end of each bucket for
 * the wire series. All parsing is date-string math through the local-time
 * Date constructor, so daylight-saving boundaries and month lengths come out
 * correct by construction; no millisecond arithmetic straddles them.
 *
 * @module @deepseek-ai/dsh-cost/calendar
 */

/** One parsed calendar day key. */
export interface DayKeyFields {
  /** Calendar year (local). */
  year: number
  /** Calendar month, 1-12 (local). */
  month: number
  /** Calendar day of month, 1-31 (local). */
  day: number
}

const DAY_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

/** The earliest representable day key (the unreadable-timestamp fold target). */
export const EPOCH_DAY_KEY = '1970-01-01'

/** Pad a calendar field to two digits ("7" → "07"). */
function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** Assemble a day key from calendar fields. */
function keyOf(year: number, month: number, day: number): string {
  return year + '-' + pad(month) + '-' + pad(day)
}

/** Local-time Date of one day key's midnight; invalid keys yield an invalid Date. */
function dateOf(key: string): Date {
  const fields = parseDayKey(key)
  return fields === null ? new Date(Number.NaN) : new Date(fields.year, fields.month - 1, fields.day)
}

/**
 * Parse a day key; keys that do not name a real calendar day read as null.
 * @param key - the "YYYY-MM-DD" key.
 * @returns the calendar fields, or null for a malformed key.
 */
export function parseDayKey(key: string): DayKeyFields | null {
  const match = DAY_KEY_PATTERN.exec(key)
  if (match === null) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  // Round-trip through the Date constructor: it normalizes out-of-range
  // fields, so a key that does not survive the trip named no real day.
  const normalized = new Date(year, month - 1, day)
  if (normalized.getFullYear() !== year || normalized.getMonth() !== month - 1 || normalized.getDate() !== day) {
    return null
  }
  return { year, month, day }
}

/**
 * The host-local calendar day key of an epoch-millisecond timestamp.
 * @param time - Unix epoch milliseconds.
 * @returns the "YYYY-MM-DD" key in the host machine's timezone.
 */
export function dayKeyOf(time: number): string {
  const date = new Date(time)
  return keyOf(date.getFullYear(), date.getMonth() + 1, date.getDate())
}

/**
 * The day key of the next calendar day.
 * @param key - a valid day key.
 * @returns the following day's key.
 */
export function nextDayKey(key: string): string {
  const date = dateOf(key)
  date.setDate(date.getDate() + 1)
  return keyOf(date.getFullYear(), date.getMonth() + 1, date.getDate())
}

/**
 * Local-midnight epoch milliseconds of one day key.
 * @param key - a valid day key.
 * @returns the day's start in Unix epoch milliseconds.
 */
export function dayStartOf(key: string): number {
  return dateOf(key).getTime()
}

/**
 * The Monday-start week bucket key containing a day (the Monday's day key).
 * @param key - a valid day key.
 * @returns the containing week's first day key.
 */
export function weekStartKey(key: string): string {
  const date = dateOf(key)
  const mondayOffset = (date.getDay() + 6) % 7
  date.setDate(date.getDate() - mondayOffset)
  return keyOf(date.getFullYear(), date.getMonth() + 1, date.getDate())
}

/**
 * The month bucket key containing a day (the month's first day key).
 * @param key - a valid day key.
 * @returns the containing month's first day key.
 */
export function monthStartKey(key: string): string {
  const fields = parseDayKey(key) as DayKeyFields
  return keyOf(fields.year, fields.month, 1)
}

/**
 * The series bucket containing one day key under a granularity, as the
 * bucket's first day key.
 * @param key - a valid day key.
 * @param granularity - the series bucket size.
 * @returns the containing bucket's first day key.
 */
export function bucketKeyOf(key: string, granularity: 'day' | 'week' | 'month'): string {
  if (granularity === 'day') return key
  if (granularity === 'week') return weekStartKey(key)
  return monthStartKey(key)
}

/**
 * The next bucket's first day key after a bucket key.
 * @param key - a bucket's first day key.
 * @param granularity - the bucket size the key was produced with.
 * @returns the following bucket's first day key.
 */
export function nextBucketKey(key: string, granularity: 'day' | 'week' | 'month'): string {
  const date = dateOf(key)
  if (granularity === 'day') date.setDate(date.getDate() + 1)
  else if (granularity === 'week') date.setDate(date.getDate() + 7)
  else date.setMonth(date.getMonth() + 1)
  return keyOf(date.getFullYear(), date.getMonth() + 1, date.getDate())
}
