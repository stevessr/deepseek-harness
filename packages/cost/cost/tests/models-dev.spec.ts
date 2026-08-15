/**
 * models.dev ingestion: both published api.json layouts, the official-source
 * heuristic, per-field price guards, the cache-file document, and the fetch
 * wrapper's transport failures.
 */

import { describe, expect, it, vi } from 'vitest'
import {
  fetchModelsDevCatalog, isOfficialPricingSource, parseModelsDevCatalog, parsePricingCatalogCache,
} from '../src/models-dev.ts'

const FLAT = {
  models: [
    {
      id: 'deepseek/deepseek-chat',
      name: 'DeepSeek Chat',
      cost: { input: 0.27, output: 1.1, cache_read: 0.07, cache_write: 0.27 },
      pricingSource: 'https://api-docs.deepseek.com/quick_start/pricing',
    },
    {
      id: 'anthropic/claude-sonnet-4',
      name: 'Claude Sonnet 4',
      cost: { input: 3, output: 15, cache_read: 0.3, cache_write: 3.75 },
      pricingSource: 'https://models.dev/',
    },
    {
      id: 'openai/gpt-4o',
      name: 'GPT-4o',
      cost: { input: 2.5, output: 10 },
    },
    {
      id: 'unknown/ghost',
      name: 'Ghost',
      cost: { input: null, output: -1, cache_read: 'lots', cache_write: 1 },
    },
    { id: 'no-cost/blank' },
    'not-an-object',
    { name: 'no-id' },
  ],
}

const PROVIDER_KEYED = {
  openai: {
    models: {
      'openai/gpt-4o': {
        name: 'GPT-4o',
        cost: { input: 2.5, output: 10 },
        pricingSource: 'https://platform.openai.com/docs/pricing',
      },
      broken: 'not-an-object',
      '': { name: 'empty key' },
    },
  },
  deepseek: {
    models: {
      'deepseek/deepseek-chat': {
        cost: { input: 0.27, output: 1.1 },
      },
    },
  },
  'not-a-provider': 'scalar',
  'no-models': { unrelated: true },
}

describe('parseModelsDevCatalog', () => {
  it('parses the flat models array, guarding every field', () => {
    const entries = parseModelsDevCatalog(FLAT)
    expect(entries.map(entry => entry.id)).toEqual([
      'deepseek/deepseek-chat', 'anthropic/claude-sonnet-4', 'openai/gpt-4o', 'unknown/ghost', 'no-cost/blank',
    ])
    expect(entries[0]).toEqual({
      id: 'deepseek/deepseek-chat',
      name: 'DeepSeek Chat',
      cost: { input: 0.27, output: 1.1, cacheRead: 0.07, cacheWrite: 0.27 },
      pricingSource: 'https://api-docs.deepseek.com/quick_start/pricing',
    })
    // Invalid price fields read as absent; absent ids and non-object entries skip.
    expect(entries[3]?.cost).toEqual({ cacheWrite: 1 })
    expect(entries[4]?.cost).toEqual({})
  })

  it('parses the provider-keyed layout', () => {
    const entries = parseModelsDevCatalog(PROVIDER_KEYED)
    expect(entries.map(entry => entry.id)).toEqual(['openai/gpt-4o', 'deepseek/deepseek-chat'])
  })

  it('rejects non-object documents', () => {
    expect(() => parseModelsDevCatalog('nope')).toThrow('must be a JSON object')
    expect(() => parseModelsDevCatalog(null)).toThrow('must be a JSON object')
  })

  it('returns an empty list for an object in neither layout', () => {
    expect(parseModelsDevCatalog({ providers: [], website_info: {} })).toEqual([])
  })
})

describe('isOfficialPricingSource', () => {
  it('accepts official provider pricing pages', () => {
    expect(isOfficialPricingSource('https://platform.openai.com/docs/pricing')).toBe(true)
    expect(isOfficialPricingSource('https://api-docs.deepseek.com/quick_start/pricing')).toBe(true)
  })

  it('rejects the catalog itself and its issue tracker', () => {
    expect(isOfficialPricingSource('https://models.dev/')).toBe(false)
    expect(isOfficialPricingSource('https://www.models.dev/model/x')).toBe(false)
    expect(isOfficialPricingSource('https://github.com/anomalyco/models.dev/issues/12')).toBe(false)
  })

  it('rejects non-URL and non-http citations', () => {
    expect(isOfficialPricingSource('')).toBe(false)
    expect(isOfficialPricingSource('not a url')).toBe(false)
    expect(isOfficialPricingSource('ftp://prices.example/table')).toBe(false)
  })
})

describe('parsePricingCatalogCache', () => {
  it('parses a stored catalog and keeps its fetch time', () => {
    const parsed = parsePricingCatalogCache({ fetchedAt: 1234, entries: FLAT.models })
    expect(parsed?.fetchedAt).toBe(1234)
    expect(parsed?.entries.map(entry => entry.id)).toEqual([
      'deepseek/deepseek-chat', 'anthropic/claude-sonnet-4', 'openai/gpt-4o', 'unknown/ghost', 'no-cost/blank',
    ])
  })

  it('reads corrupted documents as absent', () => {
    expect(parsePricingCatalogCache(null)).toBeNull()
    expect(parsePricingCatalogCache('nope')).toBeNull()
    expect(parsePricingCatalogCache({ fetchedAt: 1, entries: [] })).toBeNull()
    expect(parsePricingCatalogCache({ fetchedAt: 'whenever', entries: [FLAT.models[0]] })?.fetchedAt).toBe(0)
  })
})

describe('fetchModelsDevCatalog', () => {
  it('fetches, parses, and stamps the catalog', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => FLAT,
    })) as unknown as typeof fetch
    const catalog = await fetchModelsDevCatalog('https://models.dev/api.json', 5000, fetchImpl)
    expect(fetchImpl).toHaveBeenCalledWith('https://models.dev/api.json', { signal: expect.anything() })
    expect(catalog.entries).toHaveLength(5)
    expect(catalog.fetchedAt).toBeGreaterThan(0)
  })

  it('rejects non-ok responses and invalid documents', async () => {
    const failing = vi.fn(async () => ({ ok: false, status: 503 })) as unknown as typeof fetch
    await expect(fetchModelsDevCatalog('https://models.dev/api.json', 5000, failing))
      .rejects.toThrow('responded HTTP 503')
    const badJson = vi.fn(async () => ({ ok: true, status: 200, json: async () => { throw new Error('boom') } })) as unknown as typeof fetch
    await expect(fetchModelsDevCatalog('https://models.dev/api.json', 5000, badJson))
      .rejects.toThrow('is not valid JSON')
    const empty = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ models: [] }) })) as unknown as typeof fetch
    await expect(fetchModelsDevCatalog('https://models.dev/api.json', 5000, empty))
      .rejects.toThrow('no readable model entries')
  })

  it('combines an external cancellation signal with the deadline', async () => {
    const controller = new AbortController()
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal)
      return { ok: true, status: 200, json: async () => FLAT }
    }) as unknown as typeof fetch
    await fetchModelsDevCatalog('https://models.dev/api.json', 5000, fetchImpl, controller.signal)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
})
