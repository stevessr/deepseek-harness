/**
 * Cost settings page store: one snapshot joining the scoped usage report
 * (cost.summary over the 全部/工作区/会话 scope, 天/周/月 granularity, and
 * api/模型 dimension selectors), the pricing surface (cost.pricing), and the
 * cost settings namespace (settings.describe) for the writable flag and
 * write revisions. The host stays the single fact source — every mutation
 * writes through the wire and the page re-renders from the next load. The
 * store remembers the last selection so pushed invalidations reload the same
 * view.
 */

import type {
  CostSummary, CostUsageDimension, CostUsageGranularity, CostUsageQuery,
  CostUsageScope, PricingProfile, PricingSnapshot,
} from '@deepseek-ai/dsh-cost/client'
import type { IApiClient, SessionId, SettingsNamespaceView } from '@deepseek-ai/dsh-api-remotes/client'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'

/** The settings namespace owning manual price overrides. */
export const COST_SETTINGS_NAMESPACE = 'cost'

/** The usage view selection driving one summary load. */
export interface CostUsageSelection {
  /** Which sessions to aggregate. */
  scope: CostUsageScope
  /** Workspace directory the workspace scope aggregates; required there. */
  workspacePath?: string
  /** Session the session scope aggregates; required there. */
  sessionId?: SessionId
  /** Time-series bucket size. */
  granularity: CostUsageGranularity
  /** Grouping key of the usage rows and series cells. */
  dimension: CostUsageDimension
}

/** The selection the page opens with. */
export const DEFAULT_COST_SELECTION: CostUsageSelection = Object.freeze({
  scope: 'all',
  granularity: 'day',
  dimension: 'model',
})

/** Series length per granularity (presentation default; the host caps it). */
export const SERIES_LIMIT: Readonly<Record<CostUsageGranularity, number>> = Object.freeze({
  day: 30,
  week: 12,
  month: 12,
})

/**
 * Build the wire query for one selection. The workspace and session scopes
 * require their target; callers resolve a target before building.
 * @param selection - the resolved usage view.
 * @returns the validated wire query.
 */
export function buildCostUsageQuery(selection: CostUsageSelection): CostUsageQuery {
  const shared = {
    granularity: selection.granularity,
    dimension: selection.dimension,
    limit: SERIES_LIMIT[selection.granularity],
  }
  if (selection.scope === 'workspace') {
    if (selection.workspacePath === undefined) throw new Error('A workspace path is required for a workspace cost query')
    return { ...shared, scope: 'workspace', workspacePath: selection.workspacePath }
  }
  if (selection.scope === 'session') {
    if (selection.sessionId === undefined) throw new Error('A session id is required for a session cost query')
    return { ...shared, scope: 'session', sessionId: selection.sessionId }
  }
  return { ...shared, scope: 'all' }
}

/** Page snapshot. */
export interface CostSettingsState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  /** Whole-load failure text; row-level write failures stay in the section. */
  error: string | null
  /** Whether the settings provider accepts writes (loopback deployments). */
  writable: boolean
  /** The cost namespace view (write revision source); absent when not exposed. */
  namespace: SettingsNamespaceView | undefined
  /** The selection the summary was last loaded for. */
  query: CostUsageSelection
  /** Scoped usage report for the active selection. */
  summary: CostSummary | null
  /** Current pricing surface. */
  pricing: PricingSnapshot | null
}

/**
 * Human text for a rejected wire call. A transport failure rejects with an
 * Error; a host or a runtime can reject with anything, and the page still
 * has to say something.
 * @param error - the rejection value.
 * @returns the message to show.
 */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Format a spend in USD: two decimals above one cent, more precision below.
 * @param cost - spend in USD.
 * @returns the display string with a dollar sign.
 */
export function formatUsd(cost: number): string {
  if (!Number.isFinite(cost) || cost <= 0) return '$0.00'
  if (cost >= 0.01) return '$' + cost.toFixed(2)
  return '$' + cost.toFixed(cost < 0.0001 ? 6 : 4)
}

/**
 * Format a token count compactly (1234 → 1.2K, 1_300_000 → 1.30M).
 * @param tokens - absolute token count.
 * @returns the display string.
 */
export function formatTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens < 1000) return String(Math.max(0, Math.floor(tokens)))
  if (tokens < 1_000_000) return (tokens / 1000).toFixed(tokens < 10_000 ? 1 : 0) + 'K'
  return (tokens / 1_000_000).toFixed(2) + 'M'
}

/**
 * Add uncached input, cache-read, and cache-write tokens into the total prompt volume.
 * @param usage - one cost summary usage record.
 * @returns all provider-reported input-side tokens for the record.
 */
export function totalInputTokens(usage: {
  inputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
}): number {
  return usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens
}

/**
 * Format one series bucket's label from its start and end epoch milliseconds.
 * @param start - bucket start.
 * @param end - bucket end (exclusive).
 * @param granularity - the bucket size the series was requested with.
 * @returns a compact label (day: "8/14"; week: "8/10–8/16"; month: "2026-08").
 */
export function formatBucketLabel(start: number, end: number, granularity: CostUsageGranularity): string {
  const startDate = new Date(start)
  const endDate = new Date(end - 1)
  if (granularity === 'month') {
    return String(startDate.getFullYear()) + '-' + String(startDate.getMonth() + 1).padStart(2, '0')
  }
  const range = startDate.toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' })
  if (granularity === 'week') {
    return range + '–' + endDate.toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' })
  }
  return range
}

/** The cost settings page controller (one per settings surface). */
export class CostSettingsStore {
  /** The snapshot the section renders from (uSES-safe store). */
  readonly store: SnapshotStore<CostSettingsState> = createSnapshotStore<CostSettingsState>({
    status: 'idle',
    error: null,
    writable: false,
    namespace: undefined,
    query: DEFAULT_COST_SELECTION,
    summary: null,
    pricing: null,
  })

  /** Latest load wins; an older response never overwrites a newer one. */
  private generation = 0

  /**
   * @param api - the wire face (cost and settings domains).
   */
  constructor(private readonly api: Pick<IApiClient, 'cost' | 'settings'>) {}

  /**
   * Refresh the whole page snapshot for one selection: summary and pricing
   * in parallel, plus the settings describe for the writable flag and the
   * cost namespace's write revision. A describe failure keeps the page
   * usable read-only. An omitted selection reloads the current one.
   * @param selection - the usage view to load; omitted repeats the last one.
   * @returns nothing; the snapshot carries the outcome.
   */
  async load(selection: CostUsageSelection = this.store.getSnapshot().query): Promise<void> {
    const generation = ++this.generation
    this.store.update((s) => { s.status = 'loading'; s.error = null; s.query = selection })
    let summary: CostSummary
    let pricing: PricingSnapshot
    let writable = false
    let namespace: SettingsNamespaceView | undefined
    try {
      const [summaryResponse, pricingResponse, settingsResponse] = await Promise.all([
        this.api.cost.summary(buildCostUsageQuery(selection)),
        this.api.cost.pricing({}),
        this.api.settings.describe({}),
      ])
      if (!summaryResponse.result.ok) throw new Error(summaryResponse.result.error.message)
      if (!pricingResponse.result.ok) throw new Error(pricingResponse.result.error.message)
      summary = summaryResponse.result.value
      pricing = pricingResponse.result.value
      if (settingsResponse.result.ok) {
        writable = settingsResponse.result.value.writable
        namespace = settingsResponse.result.value.namespaces
          .find(view => view.ns === COST_SETTINGS_NAMESPACE)
      }
    } catch (error) {
      if (generation !== this.generation) return
      this.store.update((s) => {
        s.status = 'error'
        s.error = messageOf(error)
      })
      return
    }
    if (generation !== this.generation) return
    this.store.update((s) => {
      s.status = 'ready'
      s.error = null
      s.writable = writable
      s.namespace = namespace
      s.summary = summary
      s.pricing = pricing
    })
  }

  /**
   * Re-fetch the models.dev catalog through the host and reload the page.
   * @returns the failure message, or undefined once the refresh and reload landed.
   */
  async refresh(): Promise<string | undefined> {
    try {
      const response = await this.api.cost.refresh({})
      if (!response.result.ok) return response.result.error.message
    } catch (error) {
      return messageOf(error)
    }
    await this.load()
    return undefined
  }

  /**
   * Write one manual price override into the cost settings namespace.
   * @param model - pricing key (provider model id).
   * @param profile - the four override prices, USD per 1M tokens.
   * @returns the failure message, or undefined once the write and reload landed.
   */
  async saveOverride(model: string, profile: PricingProfile): Promise<string | undefined> {
    const revision = this.store.getSnapshot().namespace?.revision
    try {
      const response = await this.api.settings.update({
        ns: COST_SETTINGS_NAMESPACE,
        patch: { prices: { [model]: { ...profile } } },
        ...revision === undefined ? {} : { expectedRevision: revision },
      })
      if (!response.result.ok) return response.result.error.message
    } catch (error) {
      return messageOf(error)
    }
    await this.load()
    return undefined
  }

  /**
   * Remove one manual price override (the model falls back to the catalog or
   * the defaults).
   * @param model - pricing key to remove.
   * @returns the failure message, or undefined once the removal and reload landed.
   */
  async removeOverride(model: string): Promise<string | undefined> {
    const revision = this.store.getSnapshot().namespace?.revision
    try {
      const response = await this.api.settings.mutate({
        ns: COST_SETTINGS_NAMESPACE,
        ops: [{ op: 'unset', path: ['prices', model] }],
        ...revision === undefined ? {} : { expectedRevision: revision },
      })
      if (!response.result.ok) return response.result.error.message
    } catch (error) {
      return messageOf(error)
    }
    await this.load()
    return undefined
  }
}
