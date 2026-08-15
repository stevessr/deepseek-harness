/**
 * Model-spend accounting for the DeepSeek Harness: the usageCost session
 * projection (whole-log provider usage by model), a models.dev-backed price
 * table with manual overrides and a permanent on-disk catalog cache, and
 * the whole-user spend summary served to the Web settings surface.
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
import type {
  Config as CostConfig, CostSummary, CostSummaryRow, ModelUsage, PricingCatalog, PricingProfile, PricingSnapshot,
} from './types.ts'

export type * from './types.ts'
export { fetchModelsDevCatalog, isOfficialPricingSource, parseModelsDevCatalog, parsePricingCatalogCache } from './models-dev.ts'
export { usageCostProjectionDefinition } from './projection.ts'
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

const pricingProfileSchema = s.object({
  input: s.number().min(0).required(),
  output: s.number().min(0).required(),
  cacheRead: s.number().min(0).required(),
  cacheWrite: s.number().min(0).required(),
})

/** Loader validation for the pricing policy and the manual override table. */
export const Config: s<CostConfig> = s.object({
  pricingUrl: s.string().default(DEFAULT_PRICING_URL),
  fetchTimeoutMs: s.number().step(1).min(1).default(DEFAULT_FETCH_TIMEOUT_MS),
  defaults: pricingProfileSchema.default(DEFAULT_PRICES),
  prices: s.dict(pricingProfileSchema).default({}),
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
}

/** One merged per-model usage accumulator while summing sessions. */
interface UsageTotals extends ModelUsage {}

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
  }
}

/** Usage accumulator keyed by model id (the projection state shape). */
type ModelUsageAcc = { models: Record<string, ModelUsage> }

/** The usageCost value of one projection snapshot; absent reads as no usage. */
function usageOf(snapshot: ProjectionSnapshot): ModelUsageAcc {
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
   * Aggregate whole-user spend: list every session through the session-query
   * seam, read each one's usageCost projection (live snapshot, cached
   * checkpoint, cold fold, or a direct stored-log fold without a cache
   * service), merge by model, and price each model with the active table.
   * Rows sort by spend, most expensive first.
   * @param signal - optional cancellation for the corpus listing.
   * @returns the spend summary.
   * @throws when the session-query or session-projection seam is absent.
   */
  async summary(signal?: AbortSignal): Promise<CostSummary> {
    const sessionQuery = this.ctx.get('sessionQuery')
    const projections = this.ctx.get('sessionProjections')
    if (sessionQuery === undefined || projections === undefined) {
      throw new Error('cost: the spend summary requires the session-query and session-projection seams')
    }
    const records = await sessionQuery.listSessions(signal)
    const totals = new Map<string, UsageTotals>()
    for (const record of records) {
      const usageCost = await this.usageCostOf(record, projections, sessionQuery, signal)
      for (const [model, usage] of Object.entries(usageCost.models)) {
        const previous = totals.get(model)
        totals.set(model, previous === undefined
          ? { ...usage }
          : {
            inputTokens: previous.inputTokens + usage.inputTokens,
            outputTokens: previous.outputTokens + usage.outputTokens,
            cacheReadTokens: previous.cacheReadTokens + usage.cacheReadTokens,
            cacheWriteTokens: previous.cacheWriteTokens + usage.cacheWriteTokens,
            calls: previous.calls + usage.calls,
          })
      }
    }
    await this.ensureLoaded(signal)
    const manual = this.manualPrices()
    const rows: CostSummaryRow[] = []
    for (const [model, usage] of totals) {
      const price = resolvePrice(model, manual, this.catalog, this.defaults)
      rows.push({
        model,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        cacheReadTokens: usage.cacheReadTokens,
        cacheWriteTokens: usage.cacheWriteTokens,
        calls: usage.calls,
        costUsd: computeCostUsd(usage, price.profile),
        source: price.source,
      })
    }
    rows.sort((left, right) =>
      right.costUsd - left.costUsd || (left.model < right.model ? -1 : left.model > right.model ? 1 : 0))
    const totalsView = {
      costUsd: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      calls: 0,
    }
    for (const row of rows) {
      totalsView.costUsd += row.costUsd
      totalsView.inputTokens += row.inputTokens
      totalsView.outputTokens += row.outputTokens
      totalsView.cacheReadTokens += row.cacheReadTokens
      totalsView.cacheWriteTokens += row.cacheWriteTokens
      totalsView.calls += row.calls
    }
    return { rows, totals: totalsView }
  }

  /** Read one listed session's usageCost through the available ladders. */
  private async usageCostOf(
    record: SessionRecord,
    projections: SessionProjectionRegistry,
    sessionQuery: SessionQueryEngine,
    signal?: AbortSignal,
  ): Promise<ModelUsageAcc> {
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
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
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
