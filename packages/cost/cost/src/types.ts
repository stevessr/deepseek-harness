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

/**
 * Whole-log usage totals by model, folded from assistant/message usage
 * records. Prices never enter this value: it is pure log-derived accounting
 * that stays correct when the pricing table changes.
 */
export interface UsageCostProjection {
  /** Totals keyed by provider model id. */
  models: Record<string, ModelUsage>
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** Whole-log token usage by model; see {@link UsageCostProjection}. */
    usageCost: UsageCostProjection
  }
}

/** One model's merged usage and its spend under the active price. */
export interface CostSummaryRow extends ModelUsage {
  /** The pricing key (provider model id). */
  model: string
  /** Computed spend in USD at read time. */
  costUsd: number
  /** Where the price used for this row came from. */
  source: PriceSource
}

/** Whole-user spend summary across every listed session. */
export interface CostSummary {
  /** One row per model with recorded usage, most expensive first. */
  rows: readonly CostSummaryRow[]
  /** Summed spend and token totals. */
  totals: {
    /** Total spend in USD. */
    costUsd: number
    /** Summed un-cached input tokens. */
    inputTokens: number
    /** Summed output tokens. */
    outputTokens: number
    /** Summed cache-read tokens. */
    cacheReadTokens: number
    /** Summed cache-write tokens. */
    cacheWriteTokens: number
    /** Summed usage-reporting calls. */
    calls: number
  }
}

/** Plugin configuration. */
export interface Config {
  /** models.dev catalog endpoint. */
  pricingUrl?: string
  /** Catalog fetch deadline in milliseconds. */
  fetchTimeoutMs?: number
  /** Fallback profile for models the catalog cannot price. */
  defaults?: PricingProfile
  /** Manual per-model overrides; the settings namespace layers on top of these. */
  prices?: Record<string, PricingProfile>
}
