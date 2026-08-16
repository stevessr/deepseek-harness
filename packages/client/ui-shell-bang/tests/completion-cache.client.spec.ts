import { describe, expect, it, vi } from 'vitest'
import type { CandidateRequest, InputTriggerCandidate } from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import {
  candidateScore, completeWithCache, filterCachedCandidates, isNonWhitespaceExtension,
} from '../src/client/completion-cache.ts'

const candidate = (name: string): InputTriggerCandidate => ({ name })
const request = (query: string): CandidateRequest => ({
  query,
  position: 'leading',
  signal: new AbortController().signal,
})

describe('shell completion cache', () => {
  it('recognizes only same-prefix non-whitespace extensions', () => {
    expect(isNonWhitespaceExtension('git c', 'git ch')).toBe(true)
    expect(isNonWhitespaceExtension('git c', 'git c')).toBe(true)
    expect(isNonWhitespaceExtension('git c', 'git c ')).toBe(false)
    expect(isNonWhitespaceExtension('git c', 'go ch')).toBe(false)
  })

  it('scores prefix, ordered-subsequence, empty, and missing matches', () => {
    expect(candidateScore('checkout', '')).toBe(0)
    expect(candidateScore('checkout', 'che')).toBeGreaterThan(candidateScore('checkout', 'ct') ?? 0)
    expect(candidateScore('checkout', 'ct')).toBeDefined()
    expect(candidateScore('checkout', 'zz')).toBeUndefined()
  })

  it('filters cached rows by the current shell token and ranks prefixes first', () => {
    const rows = filterCachedCandidates([candidate('cherry'), candidate('checkout'), candidate('cat')], 'git ch')
    expect(rows.map(item => item.name)).toEqual(['cherry', 'checkout'])
    expect(rows[0]?.hint).toBe('git cherry')
    expect(filterCachedCandidates([candidate('echo')], 'git ')).toEqual([{ name: 'echo', hint: 'git echo' }])
  })

  it('evicts the least recently used cache keys', async () => {
    const cache = new Map<string, { query: string; candidates: readonly InputTriggerCandidate[] }>()
    const fetcher = vi.fn(async (req: CandidateRequest) => [candidate(req.query)])
    for (let index = 0; index < 65; index += 1) {
      await completeWithCache(cache, `s${index}`, request('x'), fetcher)
    }
    expect(cache).toHaveLength(64)
    await completeWithCache(cache, 's0', request('xy'), fetcher)
    expect(fetcher).toHaveBeenCalledTimes(66)
  })

  it('fetches once and refines eligible extensions locally', async () => {
    const cache = new Map<string, { query: string; candidates: readonly InputTriggerCandidate[] }>()
    const fetcher = vi.fn(async () => [candidate('candidate'), candidate('checkout')])
    await expect(completeWithCache(cache, 's1', request('git c'), fetcher)).resolves.toEqual([
      { name: 'candidate', hint: 'git candidate' }, { name: 'checkout', hint: 'git checkout' },
    ])
    await expect(completeWithCache(cache, 's1', request('git ch'), fetcher)).resolves.toEqual([
      { name: 'checkout', hint: 'git checkout' },
    ])
    await expect(completeWithCache(cache, 's1', request('git ch '), fetcher)).resolves.toEqual([
      { name: 'candidate', hint: 'git ch candidate' }, { name: 'checkout', hint: 'git ch checkout' },
    ])
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
})
