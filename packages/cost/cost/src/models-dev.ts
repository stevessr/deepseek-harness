/**
 * models.dev catalog ingestion: tolerant parsing of the public api.json
 * document, the official-source heuristic, and the permanent cache-file
 * document format.
 *
 * @module @deepseek-ai/dsh-cost/models-dev
 */

import type { ModelsDevEntry, PricingCatalog } from './types.ts'

/** Hosts whose pricing citations are the catalog's own pages. */
const MODELS_DEV_HOSTS = new Set(['models.dev', 'www.models.dev'])
/** The catalog's own issue tracker hosts estimation citations. */
const MODELS_DEV_GITHUB_PREFIX = '/anomalyco/models.dev'

/** Guard one optional finite non-negative catalog price. */
function priceValue(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

/** Guard one optional non-empty string field. */
function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

/** Guard one object-like value without admitting arrays. */
function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

/** Normalize one catalog entry; unreadable ids and bodies are skipped. */
function entryOf(id: string, raw: unknown): ModelsDevEntry | undefined {
  if (id.length === 0) return undefined
  const record = asRecord(raw)
  if (record === null) return undefined
  const cost = asRecord(record['cost'])
  const input = cost === null ? undefined : priceValue(cost['input'])
  const output = cost === null ? undefined : priceValue(cost['output'])
  // The published document uses snake_case; the permanent cache file stores
  // the normalized camelCase names, and the same parser must read both.
  const cacheRead = cost === null ? undefined : priceValue(cost['cache_read'] ?? cost['cacheRead'])
  const cacheWrite = cost === null ? undefined : priceValue(cost['cache_write'] ?? cost['cacheWrite'])
  const name = stringValue(record['name'])
  const pricingSource = stringValue(record['pricingSource'])
  return {
    id,
    ...name === undefined ? {} : { name },
    cost: {
      ...input === undefined ? {} : { input },
      ...output === undefined ? {} : { output },
      ...cacheRead === undefined ? {} : { cacheRead },
      ...cacheWrite === undefined ? {} : { cacheWrite },
    },
    ...pricingSource === undefined ? {} : { pricingSource },
  }
}

/**
 * Parse a models.dev api.json document, accepting both published layouts:
 * the flat { models: [...] } catalog and the provider-keyed
 * { [providerId]: { models: { [id]: entry } } } layout. Unreadable entries
 * are skipped.
 * @param json - parsed api.json document.
 * @returns the normalized entries in document order.
 * @throws when the document is not an object in either layout.
 */
export function parseModelsDevCatalog(json: unknown): ModelsDevEntry[] {
  const root = asRecord(json)
  if (root === null) {
    throw new TypeError('models.dev catalog must be a JSON object')
  }
  const flat = root['models']
  if (Array.isArray(flat)) {
    const entries: ModelsDevEntry[] = []
    for (const raw of flat) {
      const record = asRecord(raw)
      if (record === null) continue
      const id = stringValue(record['id'])
      if (id === undefined) continue
      const entry = entryOf(id, raw)
      if (entry !== undefined) entries.push(entry)
    }
    return entries
  }
  // Provider-keyed layout: { [providerId]: { models: { [id]: entry } } }.
  const entries: ModelsDevEntry[] = []
  for (const value of Object.values(root)) {
    const provider = asRecord(value)
    if (provider === null) continue
    const models = asRecord(provider['models'])
    if (models === null) continue
    for (const [id, raw] of Object.entries(models)) {
      const entry = entryOf(id, raw)
      if (entry !== undefined) entries.push(entry)
    }
  }
  return entries
}

/**
 * Whether a pricing citation names the provider's own published pricing
 * rather than the catalog's estimate: a non-empty http(s) URL not hosted on
 * models.dev itself or its GitHub issue tracker.
 * @param source - the catalog's pricingSource string.
 * @returns whether the citation counts as official.
 */
export function isOfficialPricingSource(source: string): boolean {
  let url: URL
  try {
    url = new URL(source)
  } catch {
    return false
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  if (MODELS_DEV_HOSTS.has(url.hostname)) return false
  if (url.hostname === 'github.com' && url.pathname.startsWith(MODELS_DEV_GITHUB_PREFIX)) return false
  return true
}

/**
 * Parse the permanent cache-file document (a stored catalog).
 * @param document - parsed cache-file JSON.
 * @returns the catalog, or null when the document holds no readable entry
 *   (a corrupted cache reads as absent so the first-need fetch repopulates it).
 */
export function parsePricingCatalogCache(document: unknown): PricingCatalog | null {
  const record = asRecord(document)
  if (record === null) return null
  const entries = parseModelsDevCatalog({ models: record['entries'] })
  if (entries.length === 0) return null
  const fetchedAt = typeof record['fetchedAt'] === 'number' && Number.isFinite(record['fetchedAt'])
    ? record['fetchedAt']
    : 0
  return { fetchedAt, entries }
}

/**
 * Fetch and parse the models.dev catalog with an overall deadline.
 * @param url - catalog endpoint.
 * @param timeoutMs - fetch deadline in milliseconds.
 * @param fetchImpl - fetch-shaped transport (global fetch in production).
 * @param signal - optional external cancellation, combined with the deadline.
 * @returns the catalog stamped with the fetch time.
 * @throws when the transport, HTTP status, or document fails.
 */
export async function fetchModelsDevCatalog(
  url: string,
  timeoutMs: number,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<PricingCatalog> {
  const deadline = AbortSignal.timeout(timeoutMs)
  const requestSignal = signal === undefined ? deadline : AbortSignal.any([deadline, signal])
  const response = await fetchImpl(url, { signal: requestSignal })
  if (!response.ok) {
    throw new Error('models.dev responded HTTP ' + String(response.status))
  }
  let document: unknown
  try {
    document = await response.json()
  } catch (error) {
    throw new Error('models.dev catalog is not valid JSON', { cause: error })
  }
  const entries = parseModelsDevCatalog(document)
  if (entries.length === 0) {
    throw new Error('models.dev catalog contained no readable model entries')
  }
  return { fetchedAt: Date.now(), entries }
}
