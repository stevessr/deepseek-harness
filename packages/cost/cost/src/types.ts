/**
 * Pure types of the cost domain: pricing profiles, the pricing-source
 * vocabulary, catalog entries, spend summary rows, and the one home of the
 * usageCost projection-key declaration. Two namespace projections serve it
 * — the ./types entry for host consumers, ./client for client aggregates —
 * with zero content duplication.
 *
 * Prices are US dollars per one million tokens (the models.dev unit);
 * token counts are absolute provider-reported counts.
 *
 * @module @deepseek-ai/dsh-cost/types
 */

import type { SessionId } from '@deepseek-ai/dsh-session/types'

// Marks this file a module so the declaration below AUGMENTS the projection
// table instead of declaring an ambient module.
export {}

/** One model's billing profile, in USD per one million tokens. */
export interface PricingProfile {
  /** Un-cached input tokens, USD per 1M. */
  input: number
  /** Output tokens, USD per 1M. */
  output: number
  /** Cached input read tokens, USD per 1M. */
  cacheRead: number
  /** Cached input write tokens, USD per 1M. */
  cacheWrite: number
}

/** Where the active price for one model came from. */
export type PriceSource = 'manual' | 'official' | 'estimated' | 'default'

/** Provider-agnostic price facts the models.dev catalog publishes for one model. */
export interface ModelsDevEntry {
  /** Stable catalog slug, e.g. "deepseek/deepseek-chat". */
  id: string
  /** Human-facing display name, when the catalog carries one. */
  name?: string
  /** Billing fields the catalog knows; an absent field is unknown, not zero. */
  cost: {
    input?: number
    output?: number
    cacheRead?: number
    cacheWrite?: number
  }
  /** The URL the catalog cites for this price, when it cites one. */
  pricingSource?: string
}

/** A fetched (or cache-loaded) models.dev catalog snapshot. */
export interface PricingCatalog {
  /** Epoch milliseconds when this catalog was fetched. */
  fetchedAt: number
  /** Catalog entries in catalog order. */
  entries: readonly ModelsDevEntry[]
}

/** One resolved model price. */
export interface ResolvedPrice {
  /** The pricing key this price resolves: the provider model id. */
  model: string
  /** Catalog display name, when the resolution came from the catalog. */
  name?: string
  /** Billing profile. */
  profile: PricingProfile
  /** Where the profile came from. */
  source: PriceSource
  /** The catalog's cited source URL for official/estimated sources. */
  pricingSource?: string
}

/** One flat price row for a configuration surface. */
export interface PricingRow {
  /** Pricing key (provider model id). */
  model: string
  /** Catalog display name, when the resolution came from the catalog. */
  name?: string
  /** Input price, USD per 1M. */
  input: number
  /** Output price, USD per 1M. */
  output: number
  /** Cache-read price, USD per 1M. */
  cacheRead: number
  /** Cache-write price, USD per 1M. */
  cacheWrite: number
  /** Where the profile came from. */
  source: PriceSource
  /** The catalog's cited source URL for official/estimated sources. */
  pricingSource?: string
}

/** Current pricing surface: the catalog state plus every resolved row. */
export interface PricingSnapshot {
  /** Epoch milliseconds of the catalog in use; null when no catalog loaded. */
  fetchedAt: number | null
  /** Whether the catalog in use loaded; error still serves defaults and manual rows. */
  sourceStatus: 'ok' | 'error'
  /** Last catalog load or refresh failure text; null when none. */
  sourceError: string | null
  /** The fallback profile applied to models the catalog cannot price. */
  defaults: PricingProfile
  /** One resolved row per catalog entry plus manual-only keys, sorted by model id. */
  models: readonly PricingRow[]
}

/** Provider-reported token totals for one model in one session. */
export interface ModelUsage {
  /** Un-cached input tokens. */
  inputTokens: number
  /** Output tokens. */
  outputTokens: number
  /** Cache-read input tokens. */
  cacheReadTokens: number
  /** Cache-write input tokens. */
  cacheWriteTokens: number
  /** Model calls that reported usage. */
  calls: number
}

/** One model's whole-log entry: merged usage, its provider route, and per-day splits. */
export interface UsageCostModelEntry extends ModelUsage {
  /** Provider route that produced the model's messages (first occurrence wins). */
  provider: string
  /** Usage per host-local calendar day, keyed "YYYY-MM-DD". */
  days: Record<string, ModelUsage>
}

/**
 * Whole-log usage accounting by model, folded from assistant/message usage
 * records. Prices never enter this value: it is pure log-derived accounting
 * that stays correct when the pricing table changes. Day buckets follow the
 * host machine's calendar days so the summary can group them into day, week,
 * or month series without re-reading session logs.
 */
export interface UsageCostProjection {
  /** Totals keyed by provider model id. */
  models: Record<string, UsageCostModelEntry>
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** Whole-log token usage by model; see {@link UsageCostProjection}. */
    usageCost: UsageCostProjection
  }
}

/** Which sessions the usage report aggregates. */
export type CostUsageScope = 'all' | 'workspace' | 'session'

/** Time bucket size of the usage series. */
export type CostUsageGranularity = 'day' | 'week' | 'month'

/** Grouping key of the usage rows and series cells. */
export type CostUsageDimension = 'api' | 'model'

/**
 * A usage report request: which sessions to aggregate, the time-series
 * granularity, and the grouping key. Day, week, and month boundaries follow
 * the host machine's calendar (the GUI runs on the same machine).
 */
export interface CostUsageQuery {
  /** Which sessions to aggregate. */
  scope: CostUsageScope
  /** Absolute workspace directory (a session cwd); required with scope "workspace". */
  workspacePath?: string
  /** Session id; required with scope "session". */
  sessionId?: SessionId
  /** Time-series bucket size. */
  granularity: CostUsageGranularity
  /** Grouping key of the usage rows and series cells. */
  dimension: CostUsageDimension
  /** Maximum number of series buckets, newest first; omitted uses the service cap. */
  limit?: number
}

/** Summed token usage and spend. */
export interface CostUsageTotals extends ModelUsage {
  /** Spend in USD. */
  costUsd: number
}

/** One dimension group inside one series bucket. */
export interface CostSeriesGroup extends ModelUsage {
  /** Grouping key: provider route (dimension "api") or model id (dimension "model"). */
  key: string
  /** Spend in USD. */
  costUsd: number
}

/** One time bucket of the usage series. */
export interface CostSeriesBucket {
  /** Bucket start, Unix epoch milliseconds (host-local calendar). */
  start: number
  /** Bucket end, exclusive, Unix epoch milliseconds. */
  end: number
  /** Per-dimension-group usage in this bucket, most expensive first. */
  groups: readonly CostSeriesGroup[]
  /** Bucket totals. */
  totals: CostUsageTotals
}

/** One dimension-group row of the whole-scope usage table. */
export interface CostSummaryRow extends ModelUsage {
  /** Grouping key: provider route (dimension "api") or model id (dimension "model"). */
  key: string
  /** Computed spend in USD at read time. */
  costUsd: number
  /** Where the price used for this row came from; present only for dimension "model". */
  source?: PriceSource
}

/** Scoped usage report: per-group totals, the time series, and the grand totals. */
export interface CostSummary {
  /** One row per dimension group across the whole scope, most expensive first. */
  rows: readonly CostSummaryRow[]
  /** The time series, newest bucket first; only buckets with recorded usage appear. */
  buckets: readonly CostSeriesBucket[]
  /** Whole-scope spend and token totals. */
  totals: CostUsageTotals
}

/** Plugin configuration. */
export interface CostConfig {
  /** models.dev catalog endpoint. */
  pricingUrl?: string
  /** Catalog fetch deadline in milliseconds. */
  fetchTimeoutMs?: number
  /** Fallback profile for models the catalog cannot price. */
  defaults?: PricingProfile
  /** Manual per-model overrides; the settings namespace layers on top of these. */
  prices?: Record<string, PricingProfile>
  /** Upper bound on summary series buckets (day/week/month) the service returns. */
  maxSeriesBuckets?: number
}

/** Public name of the cost plugin configuration type. */
export type Config = CostConfig
