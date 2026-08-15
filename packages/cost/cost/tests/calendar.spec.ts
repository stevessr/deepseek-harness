/**
 * Host-local calendar arithmetic: day keys parse and round-trip, day start
 * epoch milliseconds, Monday-start weeks, month buckets, and the next-bucket
 * stepping that produces the series boundaries (including month lengths and
 * year rollovers). Fixed date strings keep every expectation timezone-proof;
 * epoch-millisecond conversions depend only on the host zone the runtime
 * itself applies.
 */

import { describe, expect, it } from 'vitest'
import {
  EPOCH_DAY_KEY,
  bucketKeyOf,
  dayKeyOf,
  dayStartOf,
  monthStartKey,
  nextBucketKey,
  nextDayKey,
  parseDayKey,
  weekStartKey,
} from '@deepseek-ai/dsh-cost'

describe('day keys', () => {
  it('parses valid keys and rejects malformed ones', () => {
    expect(parseDayKey('2026-08-14')).toEqual({ year: 2026, month: 8, day: 14 })
    expect(parseDayKey('2026-01-01')).toEqual({ year: 2026, month: 1, day: 1 })
    expect(parseDayKey('not-a-date')).toBeNull()
    expect(parseDayKey('2026-02-31')).toBeNull()
    expect(parseDayKey('2026-13-01')).toBeNull()
    expect(parseDayKey('2026-1-01')).toBeNull()
    expect(parseDayKey('')).toBeNull()
  })

  it('steps to the next day across month and year boundaries', () => {
    expect(nextDayKey('2026-08-14')).toBe('2026-08-15')
    expect(nextDayKey('2026-08-31')).toBe('2026-09-01')
    expect(nextDayKey('2026-12-31')).toBe('2027-01-01')
    expect(nextDayKey('2028-02-28')).toBe('2028-02-29')
  })

  it('derives the host-local day key of an epoch instant', () => {
    // A noon instant can only land on the day the host's own calendar names;
    // re-deriving the key from the local midnight round-trips it, and the
    // instant sits between that day's start and the next day's start.
    const instant = Date.UTC(2026, 5, 10, 12)
    const key = dayKeyOf(instant)
    expect(parseDayKey(key)).not.toBeNull()
    expect(dayKeyOf(dayStartOf(key))).toBe(key)
    expect(dayStartOf(key)).toBeLessThanOrEqual(instant)
    expect(instant).toBeLessThan(dayStartOf(nextDayKey(key)))
  })

  it('round-trips day starts through the key', () => {
    for (const key of [EPOCH_DAY_KEY, '2026-01-01', '2026-06-15', '2026-12-31', '2028-02-29']) {
      expect(dayKeyOf(dayStartOf(key))).toBe(key)
    }
  })
})

describe('series buckets', () => {
  it('buckets days into Monday-start weeks', () => {
    expect(weekStartKey('2026-08-17')).toBe('2026-08-17') // Monday
    expect(weekStartKey('2026-08-14')).toBe('2026-08-10') // Friday
    expect(weekStartKey('2026-08-16')).toBe('2026-08-10') // Sunday
    expect(weekStartKey('2026-01-01')).toBe('2025-12-29') // Thursday into the previous year
    expect(bucketKeyOf('2026-08-14', 'week')).toBe('2026-08-10')
  })

  it('buckets days into calendar months', () => {
    expect(monthStartKey('2026-08-14')).toBe('2026-08-01')
    expect(monthStartKey('2026-01-01')).toBe('2026-01-01')
    expect(monthStartKey('2026-12-31')).toBe('2026-12-01')
    expect(bucketKeyOf('2026-08-14', 'month')).toBe('2026-08-01')
  })

  it('keeps day granularity as identity', () => {
    expect(bucketKeyOf('2026-08-14', 'day')).toBe('2026-08-14')
  })

  it('steps to the next bucket across every granularity', () => {
    expect(nextBucketKey('2026-08-14', 'day')).toBe('2026-08-15')
    expect(nextBucketKey('2026-08-31', 'day')).toBe('2026-09-01')
    expect(nextBucketKey('2026-08-10', 'week')).toBe('2026-08-17')
    expect(nextBucketKey('2026-12-29', 'week')).toBe('2027-01-05')
    expect(nextBucketKey('2026-08-01', 'month')).toBe('2026-09-01')
    expect(nextBucketKey('2026-12-01', 'month')).toBe('2027-01-01')
  })
})
