/**
 * Cost settings page store: one snapshot joining the whole-user spend
 * summary (cost.summary), the pricing surface (cost.pricing), and the cost
 * settings namespace (settings.describe) for the writable flag and write
 * revisions. The host stays the single fact source — every mutation writes
 * through the wire and the page re-renders from the next load.
 */

import type { CostSummary, PricingProfile, PricingSnapshot } from '@deepseek-ai/dsh-cost/client'
import type { IApiClient, SettingsNamespaceView } from '@deepseek-ai/dsh-api-remotes/client'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'

/** The settings namespace owning manual price overrides. */
export const COST_SETTINGS_NAMESPACE = 'cost'

/** Page snapshot. */
export interface CostSettingsState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  /** Whole-load failure text; row-level write failures stay in the section. */
  error: string | null
  /** Whether the settings provider accepts writes (loopback deployments). */
  writable: boolean
  /** The cost namespace view (write revision source); absent when not exposed. */
  namespace: SettingsNamespaceView | undefined
  /** Whole-user spend across every listed session. */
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

/** The cost settings page controller (one per settings surface). */
export class CostSettingsStore {
  /** The snapshot the section renders from (uSES-safe store). */
  readonly store: SnapshotStore<CostSettingsState> = createSnapshotStore<CostSettingsState>({
    status: 'idle',
    error: null,
    writable: false,
    namespace: undefined,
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
   * Refresh the whole page snapshot: summary and pricing in parallel, plus
   * the settings describe for the writable flag and the cost namespace's
   * write revision. A describe failure keeps the page usable read-only.
   * @returns nothing; the snapshot carries the outcome.
   */
  async load(): Promise<void> {
    const generation = ++this.generation
    this.store.update((s) => { s.status = 'loading'; s.error = null })
    let summary: CostSummary
    let pricing: PricingSnapshot
    let writable = false
    let namespace: SettingsNamespaceView | undefined
    try {
      const [summaryResponse, pricingResponse, settingsResponse] = await Promise.all([
        this.api.cost.summary({}),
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
