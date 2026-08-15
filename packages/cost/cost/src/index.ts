/**
 * Model-spend accounting for the DeepSeek Harness: the usageCost session
 * projection (whole-log provider usage by model plus per-host-calendar-day
 * splits), a models.dev-backed price table with manual overrides and a
 * permanent on-disk catalog cache, and the scoped spend summary served to
 * the Web settings surface (all / one workspace / one session, day / week /
 * month series, api / model grouping).
 *
 * Pricing resolution order: a manual override (settings namespace "cost",
 * layered over the composition entry), then the models.dev catalog with
 * official citations before estimates, then the configured fallback
 * defaults. The catalog cache file is permanent: it is written once per
 * first fetch or manual refresh and never expires on its own.
 *
 * @module @deepseek-ai/dsh-cost
 */

import { readFile } from 'node:fs/promises'
import { Context, Service } from '@deepseek-ai/cordis'
import s from '@deepseek-ai/schemastery'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import { installSettingsSection, settingsNamespace } from '@deepseek-ai/dsh-settings'
// Type-only: resolves ctx.sessionProjections and the snapshot read type.
import type { ProjectionSnapshot, SessionProjectionRegistry } from '@deepseek-ai/dsh-session-projection'
// Type-only: resolves ctx.sessionProjectionCache (cached checkpoints and cold reads).
import type {} from '@deepseek-ai/dsh-session-projection-cache'
// Type-only: resolves ctx.sessionQuery (the live-preferred corpus listing).
import type { SessionQueryEngine, SessionRecord } from '@deepseek-ai/dsh-session-query'
import { fetchModelsDevCatalog, parsePricingCatalogCache } from './models-dev.ts'
import { computeCostUsd, resolvePrice, resolvePricingRows } from './pricing.ts'
import { usageCostProjectionDefinition } from './projection.ts'
import { bucketKeyOf, dayStartOf, nextBucketKey } from './calendar.ts'
import type {
  CostConfig, CostSeriesBucket, CostSeriesGroup, CostSummary, CostSummaryRow,
  CostUsageQuery, CostUsageTotals, ModelUsage, PriceSource, PricingCatalog, PricingProfile,
  PricingSnapshot, UsageCostProjection,
} from './types.ts'

export type * from './types.ts'
export { fetchModelsDevCatalog, isOfficialPricingSource, parseModelsDevCatalog, parsePricingCatalogCache } from './models-dev.ts'
export { usageCostProjectionDefinition } from './projection.ts'
export {
  EPOCH_DAY_KEY,
  bucketKeyOf,
  dayKeyOf,
  dayStartOf,
  monthStartKey,
  nextBucketKey,
  nextDayKey,
  parseDayKey,
  weekStartKey,
} from './calendar.ts'
export {
  CACHE_READ_INPUT_RATIO,
  CACHE_WRITE_INPUT_RATIO,
  DEFAULT_OUTPUT_INPUT_RATIO,
  computeCostUsd,
  isOfficial,
  manualPriceFor,
  profileOfEntry,
  resolvePrice,
  resolvePricingRows,
  toPricingRow,
} from './pricing.ts'

/** Fallback profile for models the catalog cannot price, in USD per 1M tokens. */
export const DEFAULT_PRICES: PricingProfile = Object.freeze({
  input: 15,
  output: 75,
  cacheRead: 5,
  cacheWrite: 10,
})
/** models.dev catalog endpoint. */
export const DEFAULT_PRICING_URL = 'https://models.dev/api.json'
/** Catalog fetch deadline in milliseconds. */
export const DEFAULT_FETCH_TIMEOUT_MS = 15_000
/** Default upper bound on the summary time series' bucket count. */
export const DEFAULT_MAX_SERIES_BUCKETS = 366

const pricingProfileSchema = s.object({
  input: s.number().min(0).required(),
  output: s.number().min(0).required(),
  cacheRead: s.number().min(0).required(),
  cacheWrite: s.number().min(0).required(),
})

/** Loader validation for the pricing policy, the manual override table, and the series cap. */
export const Config: s<CostConfig> = s.object({
  pricingUrl: s.string().default(DEFAULT_PRICING_URL),
  fetchTimeoutMs: s.number().step(1).min(1).default(DEFAULT_FETCH_TIMEOUT_MS),
  defaults: pricingProfileSchema.default(DEFAULT_PRICES),
  prices: s.dict(pricingProfileSchema).default({}),
  maxSeriesBuckets: s.number().step(1).min(1).max(3660).default(DEFAULT_MAX_SERIES_BUCKETS),
})

/** The settings namespace holding user-authored manual overrides. */
const COST_SETTINGS_NS = settingsNamespace('cost')

/** The settings section value: manual overrides, layered over the entry config. */
interface CostSettingsSection {
  prices: Record<string, PricingProfile>
}

interface ResolvedConfig {
  pricingUrl: string
  fetchTimeoutMs: number
  defaults: PricingProfile
  prices: Record<string, PricingProfile>
  maxSeriesBuckets: number
}

/** One merged usage accumulator while summing sessions and buckets. */
interface UsageTotals extends ModelUsage {}

/** All-zero usage base for totals views (never aliased outward). */
const ZERO_USAGE: UsageTotals = Object.freeze({
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  calls: 0,
})

/** Merge one usage record onto a totals base (a fresh accumulator each call). */
function mergeUsage(base: UsageTotals | undefined, usage: ModelUsage): UsageTotals {
  if (base === undefined) {
    return {
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      cacheReadTokens: usage.cacheReadTokens,
      cacheWriteTokens: usage.cacheWriteTokens,
      calls: usage.calls,
    }
  }
  return {
    inputTokens: base.inputTokens + usage.inputTokens,
    outputTokens: base.outputTokens + usage.outputTokens,
    cacheReadTokens: base.cacheReadTokens + usage.cacheReadTokens,
    cacheWriteTokens: base.cacheWriteTokens + usage.cacheWriteTokens,
    calls: base.calls + usage.calls,
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    cost: CostService
  }
}

/** Human text for a rejected operation. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Resolve loader defaults before the service starts any work. */
function resolveConfig(config: CostConfig): ResolvedConfig {
  return {
    pricingUrl: config.pricingUrl ?? DEFAULT_PRICING_URL,
    fetchTimeoutMs: config.fetchTimeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS,
    defaults: { ...DEFAULT_PRICES, ...config.defaults },
    prices: config.prices ?? {},
    maxSeriesBuckets: config.maxSeriesBuckets ?? DEFAULT_MAX_SERIES_BUCKETS,
  }
}

/** The usageCost value of one projection snapshot; absent reads as no usage. */
function usageOf(snapshot: ProjectionSnapshot): UsageCostProjection {
  return snapshot.values['usageCost'] ?? { models: {} }
}

/**
 * Cost capability service: registers the usageCost projection, owns the
 * permanent models.dev catalog cache, resolves prices, and serves the
 * pricing and whole-user spend summaries. Catalog I/O is lazy — the cache
 * loads on first need and the initial fetch runs only when no cache file
 * exists yet, so deployments that never open the cost surface make no
 * network requests.
 */
export class CostService extends Service {
  /** Loader validation; the settings namespace layers "prices" over the entry config. */
  static Config: s<CostConfig> = Config

  private readonly defaults: PricingProfile
  private readonly pricingUrl: string
  private readonly fetchTimeoutMs: number
  private readonly maxSeriesBuckets: number
  /** Authoritative manual-price source: settings scope when attached, entry config otherwise. */
  private sectionSource: () => CostSettingsSection
  private catalog: PricingCatalog | null = null
  private catalogError: string | null = null
  private loaded = false
  private tail: Promise<void> | null = null

  /**
   * @param ctx - owning context.
   * @param config - validated pricing policy and entry-level manual overrides.
   */
  constructor(ctx: Context, config: CostConfig = {}) {
    super(ctx, 'cost')
    const resolved = resolveConfig(config)
    this.defaults = { ...resolved.defaults }
    this.pricingUrl = resolved.pricingUrl
    this.fetchTimeoutMs = resolved.fetchTimeoutMs
    this.maxSeriesBuckets = resolved.maxSeriesBuckets
    this.sectionSource = () => ({ prices: resolved.prices })

    installSettingsSection(ctx, COST_SETTINGS_NS, s.object({
      prices: s.dict(pricingProfileSchema).default({}),
    }), { prices: resolved.prices }, {
      setSource: (source) => { this.sectionSource = source },
      onChange: () => {},
    })

    ctx.inject(['sessionProjections'], (projectionCtx) => {
      projectionCtx.sessionProjections.register(usageCostProjectionDefinition)
    })
  }

  /**
   * Current pricing surface: catalog state plus one resolved row per catalog
   * entry and per manual-only override, sorted by model id. Never rejects —
   * a failed catalog load serves manual rows and defaults and reports the
   * failure in sourceError.
   * @param signal - optional cancellation for the first-need catalog load.
   * @returns the pricing snapshot.
   */
  async pricing(signal?: AbortSignal): Promise<PricingSnapshot> {
    await this.ensureLoaded(signal)
    return {
      fetchedAt: this.catalog?.fetchedAt ?? null,
      sourceStatus: this.catalog === null ? 'error' : 'ok',
      sourceError: this.catalogError,
      defaults: { ...this.defaults },
      models: resolvePricingRows(this.catalog, this.manualPrices(), this.defaults),
    }
  }

  /**
   * Fetch the models.dev catalog now and persist it as the permanent cache,
   * replacing the in-memory table. Concurrent calls share one fetch; a
   * failed fetch keeps the last good catalog and reports the failure in the
   * snapshot.
   * @param signal - optional external cancellation.
   * @returns the pricing surface after the refresh settles.
   */
  async refresh(signal?: AbortSignal): Promise<PricingSnapshot> {
    await this.ensureLoaded(signal)
    this.tail ??= this.doRefresh(signal)
    await this.tail
    return this.pricing()
  }

  /**
   * Scoped usage report: list every session through the session-query seam,
   * keep the ones the scope selects (all, one workspace's cwd, or one
   * session), read each one's usageCost projection (live snapshot, cached
   * checkpoint, cold fold, or a direct stored-log fold without a cache
   * service), and price each model with the active table. Rows and series
   * groups follow the dimension (provider route or model id); series buckets
   * follow the granularity over host-local calendar days, newest first, and
   * only buckets with recorded usage appear.
   * @param query - scope, granularity, dimension, and optional bucket limit.
   * @param signal - optional cancellation for the corpus listing.
   * @returns the scoped summary.
   * @throws when the session-query or session-projection seam is absent, or
   *   a workspace/session scope misses its target.
   */
  async summary(query: CostUsageQuery, signal?: AbortSignal): Promise<CostSummary> {
    const sessionQuery = this.ctx.get('sessionQuery')
    const projections = this.ctx.get('sessionProjections')
    if (sessionQuery === undefined || projections === undefined) {
      throw new Error('cost: the spend summary requires the session-query and session-projection seams')
    }
    this.assertSummaryQuery(query)
    const records = await sessionQuery.listSessions(signal)
    await this.ensureLoaded(signal)
    const manual = this.manualPrices()

    // Merged whole-scope totals per model (its provider route rides along),
    // plus per-series-bucket usage per model, so pricing stays per model.
    const modelTotals = new Map<string, { usage: UsageTotals; provider: string }>()
    const bucketUsage = new Map<string, Map<string, UsageTotals>>()
    for (const record of records) {
      if (!this.recordInScope(record, query)) continue
      const usageCost = await this.usageCostOf(record, projections, sessionQuery, signal)
      for (const [model, entry] of Object.entries(usageCost.models)) {
        const previous = modelTotals.get(model)
        modelTotals.set(model, {
          usage: mergeUsage(previous?.usage, entry),
          provider: previous?.provider ?? entry.provider,
        })
        for (const [dayKey, dayUsage] of Object.entries(entry.days)) {
          const bucketKey = bucketKeyOf(dayKey, query.granularity)
          let bucket = bucketUsage.get(bucketKey)
          if (bucket === undefined) {
            bucket = new Map()
            bucketUsage.set(bucketKey, bucket)
          }
          bucket.set(model, mergeUsage(bucket.get(model), dayUsage))
        }
      }
    }

    const groupKeyOf = (model: string): string => {
      if (query.dimension === 'model') return model
      // The provider route rides the merged model totals; every model with
      // usage carries one.
      return modelTotals.get(model)?.provider ?? model
    }

    // Whole-scope rows: dimension groups priced per model, then merged.
    const rowUsage = new Map<string, UsageTotals>()
    const rowCost = new Map<string, number>()
    const rowSource = new Map<string, PriceSource>()
    for (const [model, { usage }] of modelTotals) {
      const price = resolvePrice(model, manual, this.catalog, this.defaults)
      const key = groupKeyOf(model)
      rowUsage.set(key, mergeUsage(rowUsage.get(key), usage))
      rowCost.set(key, (rowCost.get(key) ?? 0) + computeCostUsd(usage, price.profile))
      if (query.dimension === 'model') rowSource.set(key, price.source)
    }
    const rows: CostSummaryRow[] = [...rowUsage.keys()].map(key => ({
      key,
      ...rowUsage.get(key) as UsageTotals,
      costUsd: rowCost.get(key) as number,
      ...query.dimension === 'model' ? { source: rowSource.get(key) as PriceSource } : {},
    }))
    rows.sort((left, right) =>
      right.costUsd - left.costUsd || left.key.localeCompare(right.key))

    // Series buckets: newest first, capped at the configured bound.
    const cap = Math.min(query.limit ?? this.maxSeriesBuckets, this.maxSeriesBuckets)
    const ordered = [...bucketUsage.keys()]
      .sort((left, right) => dayStartOf(left) - dayStartOf(right))
    const buckets: CostSeriesBucket[] = ordered.slice(-cap).map((bucketKey) => {
      const byModel = bucketUsage.get(bucketKey) as Map<string, UsageTotals>
      const groups = new Map<string, { usage: UsageTotals; cost: number }>()
      for (const [model, usage] of byModel) {
        const price = resolvePrice(model, manual, this.catalog, this.defaults)
        const key = groupKeyOf(model)
        const previousGroup = groups.get(key)
        groups.set(key, {
          usage: mergeUsage(previousGroup?.usage, usage),
          cost: (previousGroup?.cost ?? 0) + computeCostUsd(usage, price.profile),
        })
      }
      const groupRows: CostSeriesGroup[] = [...groups.keys()].map(key => ({
        key,
        ...groups.get(key)?.usage as UsageTotals,
        costUsd: groups.get(key)?.cost as number,
      }))
      groupRows.sort((left, right) =>
        right.costUsd - left.costUsd || left.key.localeCompare(right.key))
      const totals: CostUsageTotals = { ...ZERO_USAGE, costUsd: 0 }
      for (const group of groupRows) {
        totals.costUsd += group.costUsd
        totals.inputTokens += group.inputTokens
        totals.outputTokens += group.outputTokens
        totals.cacheReadTokens += group.cacheReadTokens
        totals.cacheWriteTokens += group.cacheWriteTokens
        totals.calls += group.calls
      }
      return {
        start: dayStartOf(bucketKey),
        end: dayStartOf(nextBucketKey(bucketKey, query.granularity)),
        groups: groupRows,
        totals,
      }
    }).reverse()

    const totals: CostUsageTotals = { ...ZERO_USAGE, costUsd: 0 }
    for (const row of rows) {
      totals.costUsd += row.costUsd
      totals.inputTokens += row.inputTokens
      totals.outputTokens += row.outputTokens
      totals.cacheReadTokens += row.cacheReadTokens
      totals.cacheWriteTokens += row.cacheWriteTokens
      totals.calls += row.calls
    }
    return { rows, buckets, totals }
  }

  /** Fail loud on a scope that misses the target it needs to select. */
  private assertSummaryQuery(query: CostUsageQuery): void {
    if (query.scope === 'workspace' && (query.workspacePath === undefined || query.workspacePath === '')) {
      throw new Error('cost: workspace scope requires a non-empty workspacePath')
    }
    if (query.scope === 'session' && query.sessionId === undefined) {
      throw new Error('cost: session scope requires a sessionId')
    }
  }

  /** Whether one listed session belongs to the requested scope. */
  private recordInScope(record: SessionRecord, query: CostUsageQuery): boolean {
    if (query.scope === 'all') return true
    if (query.scope === 'workspace') return record.header.cwd === query.workspacePath
    return record.header.id === query.sessionId
  }

  /** Read one listed session's usageCost through the available ladders. */
  private async usageCostOf(
    record: SessionRecord,
    projections: SessionProjectionRegistry,
    sessionQuery: SessionQueryEngine,
    signal?: AbortSignal,
  ): Promise<UsageCostProjection> {
    if (record.live) {
      const session = this.ctx.get('sessions')?.get(record.header.id)
      if (session !== undefined) {
        return usageOf(projections.snapshot(session))
      }
    }
    const cache = this.ctx.get('sessionProjectionCache')
    if (cache !== undefined) {
      const cached = cache.cachedSnapshot(record.header)
      if (cached !== undefined && cached.values['usageCost'] !== undefined) {
        return usageOf(cached)
      }
      try {
        return usageOf(await cache.coldSnapshot(record.header.id, signal))
      } catch (error) {
        // A listed session can disappear between the listing and the cold
        // read (deleted store, racing removal); it stays uncounted.
        this.ctx.logger.warn('cost: cold read of session "%s" failed; its usage stays uncounted: %s',
          record.header.id, messageOf(error))
        return { models: {} }
      }
    }
    const loaded = await sessionQuery.readSession(record.header.id)
    let state = usageCostProjectionDefinition.init()
    for (const event of loaded.events) state = usageCostProjectionDefinition.apply(state, event)
    return { models: usageCostProjectionDefinition.view(state).models }
  }

  /** Load the catalog once from the permanent cache, or fetch it on first need. */
  private ensureLoaded(signal?: AbortSignal): Promise<void> {
    if (this.loaded) return Promise.resolve()
    this.tail ??= this.load(signal)
    return this.tail
  }

  /** The shared load tail: cache file first, first fetch otherwise. */
  private async load(signal?: AbortSignal): Promise<void> {
    try {
      const cached = await this.readCacheFile()
      if (cached !== null) {
        this.catalog = cached
      } else {
        const catalog = await fetchModelsDevCatalog(this.pricingUrl, this.fetchTimeoutMs, fetch, signal)
        this.catalog = catalog
        try {
          await this.writeCacheFile(catalog)
        } catch (error) {
          this.ctx.logger.warn('cost: catalog cache write failed: %s', messageOf(error))
        }
      }
    } catch (error) {
      this.catalogError = messageOf(error)
      this.ctx.logger.warn('cost: catalog load failed: %s', this.catalogError)
    } finally {
      this.loaded = true
      this.tail = null
    }
  }

  /** The shared refresh tail: fetch, persist, replace. */
  private async doRefresh(signal?: AbortSignal): Promise<void> {
    try {
      const catalog = await fetchModelsDevCatalog(this.pricingUrl, this.fetchTimeoutMs, fetch, signal)
      this.catalog = catalog
      this.catalogError = null
      try {
        await this.writeCacheFile(catalog)
      } catch (error) {
        this.ctx.logger.warn('cost: catalog cache write failed: %s', messageOf(error))
      }
    } catch (error) {
      this.catalogError = messageOf(error)
      this.ctx.logger.warn('cost: catalog refresh failed: %s', this.catalogError)
    } finally {
      this.loaded = true
      this.tail = null
    }
  }

  /** Current manual override table (settings layer when attached). */
  private manualPrices(): Readonly<Record<string, PricingProfile>> {
    return this.sectionSource().prices
  }

  /** The permanent catalog cache path under the harness home. */
  private cachePath(): string {
    return dshHomePath('cost', 'models-dev.json')
  }

  /** Read the permanent cache file; a corrupted document reads as absent. */
  private async readCacheFile(): Promise<PricingCatalog | null> {
    let text: string
    try {
      text = await readFile(this.cachePath(), 'utf8')
    } catch (error) {
      // A missing file reads as absent; a non-directory ancestor also means
      // no cache file can exist at the path, so both read as absent and the
      // first-need fetch repopulates (its cache write then fails on its own).
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'ENOENT' || code === 'ENOTDIR') return null
      throw error
    }
    let document: unknown
    try {
      document = JSON.parse(text)
    } catch (error) {
      // A corrupted cache reads as absent: the first-need fetch repopulates it.
      this.ctx.logger.warn('cost: models.dev cache file is not valid JSON (%s); refetching', messageOf(error))
      return null
    }
    return parsePricingCatalogCache(document)
  }

  /** Replace the permanent cache file in one atomic step. */
  private async writeCacheFile(catalog: PricingCatalog): Promise<void> {
    await writeFileAtomic(this.cachePath(), JSON.stringify(catalog), { mode: 0o600 })
  }
}

export default CostService
