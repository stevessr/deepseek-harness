/**
 * Price resolution: the manual layer, exact and suffix catalog matches,
 * official-before-estimated preference, gap derivation, the fallback
 * defaults, and the flat row surface.
 */

import { describe, expect, it } from 'vitest'
import {
  CACHE_READ_INPUT_RATIO, CACHE_WRITE_INPUT_RATIO, DEFAULT_OUTPUT_INPUT_RATIO,
  computeCostUsd, manualPriceFor, profileOfEntry, resolvePrice, resolvePricingRows, toPricingRow,
} from '../src/pricing.ts'
import type { ModelsDevEntry, PricingCatalog, PricingProfile } from '../src/types.ts'

const DEFAULTS: PricingProfile = { input: 15, output: 75, cacheRead: 5, cacheWrite: 10 }

function entry(id: string, cost: ModelsDevEntry['cost'], pricingSource?: string): ModelsDevEntry {
  return { id, cost, ...pricingSource === undefined ? {} : { pricingSource } }
}

const CATALOG: PricingCatalog = {
  fetchedAt: 1,
  entries: [
    entry('deepseek/deepseek-chat', { input: 0.27, output: 1.1 }, 'https://api-docs.deepseek.com/pricing'),
    entry('openai/gpt-4o', { input: 2.5, output: 10 }, 'https://platform.openai.com/docs/pricing'),
    entry('other/gpt-4o', { input: 3, output: 12 }),
    entry('anthropic/claude-sonnet-4', { input: 3, output: 15 }, 'https://models.dev/'),
    entry('gateway/ghost', {}),
  ],
}

describe('profileOfEntry', () => {
  it('falls back to the defaults whole when the entry has no price at all', () => {
    expect(profileOfEntry(entry('x/y', {}), DEFAULTS)).toEqual(DEFAULTS)
  })

  it('derives missing fields from the known input', () => {
    const profile = profileOfEntry(entry('x/y', { input: 2 }), DEFAULTS)
    expect(profile).toEqual({
      input: 2,
      output: 2 * DEFAULT_OUTPUT_INPUT_RATIO,
      cacheRead: 2 * CACHE_READ_INPUT_RATIO,
      cacheWrite: 2 * CACHE_WRITE_INPUT_RATIO,
    })
  })

  it('derives input from a known output and keeps catalog cache prices', () => {
    const profile = profileOfEntry(entry('x/y', { output: 20, cacheRead: 1 }), DEFAULTS)
    expect(profile.input).toBe(20 / DEFAULT_OUTPUT_INPUT_RATIO)
    expect(profile.output).toBe(20)
    expect(profile.cacheRead).toBe(1)
    expect(profile.cacheWrite).toBe(profile.input * CACHE_WRITE_INPUT_RATIO)
  })
})

describe('manualPriceFor', () => {
  const PROFILE = { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 }

  it('matches the exact key first', () => {
    expect(manualPriceFor('deepseek-chat', { 'deepseek-chat': PROFILE })).toEqual(PROFILE)
  })

  it('matches a unique suffix key in either direction', () => {
    expect(manualPriceFor('deepseek/deepseek-chat', { 'deepseek-chat': PROFILE })).toEqual(PROFILE)
    expect(manualPriceFor('deepseek-chat', { 'deepseek/deepseek-chat': PROFILE })).toEqual(PROFILE)
  })

  it('answers nothing for ambiguous or absent suffix keys', () => {
    expect(manualPriceFor('gpt-4o', { 'openai/gpt-4o': PROFILE, 'other/gpt-4o': PROFILE })).toBeUndefined()
    expect(manualPriceFor('absent', { 'deepseek-chat': PROFILE })).toBeUndefined()
  })
})

describe('resolvePrice', () => {
  it('lets a manual override win over every catalog entry', () => {
    const resolved = resolvePrice('deepseek-chat', { 'deepseek-chat': { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 } }, CATALOG, DEFAULTS)
    expect(resolved).toEqual({ model: 'deepseek-chat', profile: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 }, source: 'manual' })
  })

  it('prefers the exact slug match over a suffix collision', () => {
    const resolved = resolvePrice('gpt-4o', {}, CATALOG, DEFAULTS)
    expect(resolved).toMatchObject({ model: 'gpt-4o', source: 'official', profile: { input: 2.5, output: 10 } })
    expect(resolved.pricingSource).toBe('https://platform.openai.com/docs/pricing')
  })

  it('prefers the official citation among suffix-only matches', () => {
    const catalog: PricingCatalog = {
      fetchedAt: 1,
      entries: [
        entry('estimated/claude-sonnet-4', { input: 1, output: 2 }),
        entry('official/claude-sonnet-4', { input: 3, output: 15 }, 'https://www.anthropic.com/pricing'),
      ],
    }
    const resolved = resolvePrice('claude-sonnet-4', {}, catalog, DEFAULTS)
    expect(resolved).toMatchObject({ source: 'official', profile: { input: 3, output: 15 } })
  })

  it('labels non-official citations as estimated', () => {
    const resolved = resolvePrice('claude-sonnet-4', {}, CATALOG, DEFAULTS)
    expect(resolved.source).toBe('estimated')
  })

  it('labels unpriced entries as default and falls back', () => {
    const resolved = resolvePrice('gateway/ghost', {}, CATALOG, DEFAULTS)
    expect(resolved).toEqual({ model: 'gateway/ghost', profile: DEFAULTS, source: 'default' })
  })

  it('answers defaults for unknown models and without a catalog', () => {
    expect(resolvePrice('anything', {}, null, DEFAULTS)).toEqual({ model: 'anything', profile: DEFAULTS, source: 'default' })
  })

  it('answers defaults for a model no catalog entry matches', () => {
    expect(resolvePrice('never-listed', {}, CATALOG, DEFAULTS)).toEqual({
      model: 'never-listed', profile: DEFAULTS, source: 'default',
    })
  })

  it('treats prototype-named override keys as absent', () => {
    const manual = { '__proto__': { input: 9, output: 9, cacheRead: 9, cacheWrite: 9 } }
    expect(resolvePrice('__proto__', manual, null, DEFAULTS)).toEqual({
      model: '__proto__', profile: DEFAULTS, source: 'default',
    })
  })
})

describe('resolvePricingRows / toPricingRow / computeCostUsd', () => {
  it('flattens every catalog entry plus manual-only keys, sorted by model id', () => {
    const rows = resolvePricingRows(CATALOG, { 'custom/model': { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 } }, DEFAULTS)
    expect(rows.map(row => row.model)).toEqual([
      'anthropic/claude-sonnet-4', 'custom/model', 'deepseek/deepseek-chat', 'gateway/ghost', 'openai/gpt-4o', 'other/gpt-4o',
    ])
    const custom = rows.find(row => row.model === 'custom/model')
    expect(custom).toEqual({ model: 'custom/model', input: 1, output: 2, cacheRead: 3, cacheWrite: 4, source: 'manual' })
    const named = rows.find(row => row.model === 'deepseek/deepseek-chat')
    expect(named?.source).toBe('official')
    expect(named?.pricingSource).toBe('https://api-docs.deepseek.com/pricing')
  })

  it('keeps one row when a manual key collides with a catalog id', () => {
    const rows = resolvePricingRows(CATALOG, {
      'openai/gpt-4o': { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 },
    }, DEFAULTS)
    const collided = rows.filter(row => row.model === 'openai/gpt-4o')
    expect(collided).toHaveLength(1)
    expect(collided[0]).toMatchObject({ source: 'manual', input: 1, output: 2, cacheRead: 3, cacheWrite: 4 })
  })

  it('projects a resolved price onto its flat row', () => {
    expect(toPricingRow({
      model: 'm',
      name: 'Model',
      profile: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 },
      source: 'estimated',
      pricingSource: 'https://example.com/pricing',
    })).toEqual({
      model: 'm', name: 'Model', input: 1, output: 2, cacheRead: 3, cacheWrite: 4,
      source: 'estimated', pricingSource: 'https://example.com/pricing',
    })
  })

  it('prices a usage accumulator in USD per 1M tokens', () => {
    const usage = { inputTokens: 1_000_000, outputTokens: 500_000, cacheReadTokens: 100_000, cacheWriteTokens: 200_000, calls: 1 }
    const cost = computeCostUsd(usage, { input: 2, output: 4, cacheRead: 1, cacheWrite: 3 })
    expect(cost).toBeCloseTo(2 + 2 + 0.1 + 0.6)
  })
})
