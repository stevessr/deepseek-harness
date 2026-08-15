/**
 * Price resolution for the cost domain: the manual layer, the models.dev
 * catalog (official citations first), gap derivation for partially priced
 * entries, and the fallback defaults. Pure functions only — no I/O.
 *
 * @module @deepseek-ai/dsh-cost/pricing
 */

import { isOfficialPricingSource } from './models-dev.ts'
import type {
  ModelsDevEntry, ModelUsage, PricingCatalog, PricingProfile, PricingRow, ResolvedPrice,
} from './types.ts'

/** Output per input ratio used to fill a missing output price (the shipped default's own ratio). */
export const DEFAULT_OUTPUT_INPUT_RATIO = 5
/** Cache-read per input ratio used to fill a missing cache-read price. */
export const CACHE_READ_INPUT_RATIO = 0.1
/** Cache-write per input ratio used to fill a missing cache-write price. */
export const CACHE_WRITE_INPUT_RATIO = 1.25

/**
 * Whether one catalog entry cites an official pricing page.
 * @param entry - catalog entry.
 * @returns whether its pricingSource counts as official.
 */
export function isOfficial(entry: ModelsDevEntry): boolean {
  return entry.pricingSource !== undefined && isOfficialPricingSource(entry.pricingSource)
}

/**
 * Fill the four profile fields from a possibly partial entry. An entry
 * without any input or output price is unpriced and falls back to the
 * defaults whole; a known input or output fills unknown fields
 * proportionally (output = input × 5, cache read = input × 0.1, cache
 * write = input × 1.25 — the ratios the published cache-pricing providers
 * use).
 * @param entry - catalog entry.
 * @param defaults - fallback profile for unpriced entries.
 * @returns the complete profile.
 */
export function profileOfEntry(entry: ModelsDevEntry, defaults: PricingProfile): PricingProfile {
  const input = entry.cost.input
  const output = entry.cost.output
  if (input === undefined && output === undefined) return defaults
  // Output is defined here: the both-undefined case returned the defaults above.
  const resolvedInput = input ?? (output as number) / DEFAULT_OUTPUT_INPUT_RATIO
  const resolvedOutput = output ?? resolvedInput * DEFAULT_OUTPUT_INPUT_RATIO
  return {
    input: resolvedInput,
    output: resolvedOutput,
    cacheRead: entry.cost.cacheRead ?? resolvedInput * CACHE_READ_INPUT_RATIO,
    cacheWrite: entry.cost.cacheWrite ?? resolvedInput * CACHE_WRITE_INPUT_RATIO,
  }
}

/**
 * Find one manual override for a model key: the exact key, else the unique
 * override key whose last segment equals the model's last segment — so a
 * bare provider model id override ("deepseek-chat") also applies to a
 * catalog slug row ("deepseek/deepseek-chat") and back. Ambiguous suffix
 * matches answer nothing (deterministic: the user keys them exactly).
 * @param model - pricing key.
 * @param manualPrices - manual override table.
 * @returns the override profile, or undefined.
 */
export function manualPriceFor(
  model: string,
  manualPrices: Readonly<Record<string, PricingProfile>>,
): PricingProfile | undefined {
  // Own-key check: override keys are user-authored strings, so prototype
  // names must read as absent, not as inherited values.
  if (Object.hasOwn(manualPrices, model)) return manualPrices[model]
  // A split always yields at least one segment; the last one is the suffix key.
  const target = model.split('/').at(-1) as string
  const matches = Object.keys(manualPrices).filter(key => key.split('/').at(-1) === target)
  if (matches.length !== 1) return undefined
  const matched = matches[0] as string
  return manualPrices[matched]
}

/**
 * Resolve one model's price: a manual override wins, then the best catalog
 * entry — exact slug match first, then a unique suffix match (the slug's
 * last segment equals the provider model id), official citations before
 * estimates — then the fallback defaults.
 * @param model - pricing key (provider model id).
 * @param manualPrices - manual override table.
 * @param catalog - catalog to search, or null when none loaded.
 * @param defaults - fallback profile.
 * @returns the resolved price.
 */
export function resolvePrice(
  model: string,
  manualPrices: Readonly<Record<string, PricingProfile>>,
  catalog: PricingCatalog | null,
  defaults: PricingProfile,
): ResolvedPrice {
  const manual = manualPriceFor(model, manualPrices)
  if (manual !== undefined) {
    return { model, profile: manual, source: 'manual' }
  }
  if (catalog !== null) {
    const entries = catalog.entries.filter(entry =>
      entry.id === model || entry.id.split('/').at(-1) === model)
    const entry = entries.find(candidate => candidate.id === model)
      ?? entries.find(isOfficial)
      ?? entries[0]
    if (entry !== undefined) {
      const priced = entry.cost.input !== undefined || entry.cost.output !== undefined
      return {
        model,
        ...entry.name === undefined ? {} : { name: entry.name },
        profile: profileOfEntry(entry, defaults),
        source: priced ? (isOfficial(entry) ? 'official' : 'estimated') : 'default',
        ...entry.pricingSource === undefined ? {} : { pricingSource: entry.pricingSource },
      }
    }
  }
  return { model, profile: defaults, source: 'default' }
}

/**
 * Project one resolved price onto its flat configuration-surface row.
 * @param resolved - the resolved model price.
 * @returns the price row consumed by configuration surfaces.
 */
export function toPricingRow(resolved: ResolvedPrice): PricingRow {
  return {
    model: resolved.model,
    ...resolved.name === undefined ? {} : { name: resolved.name },
    input: resolved.profile.input,
    output: resolved.profile.output,
    cacheRead: resolved.profile.cacheRead,
    cacheWrite: resolved.profile.cacheWrite,
    source: resolved.source,
    ...resolved.pricingSource === undefined ? {} : { pricingSource: resolved.pricingSource },
  }
}

/**
 * Resolve the whole pricing surface: one row per catalog entry plus one per
 * manual-only override, sorted by model id.
 * @param catalog - catalog in use, or null when none loaded.
 * @param manualPrices - manual override table.
 * @param defaults - fallback profile.
 * @returns the flat sorted rows.
 */
export function resolvePricingRows(
  catalog: PricingCatalog | null,
  manualPrices: Readonly<Record<string, PricingProfile>>,
  defaults: PricingProfile,
): PricingRow[] {
  const seen = new Set<string>()
  const rows: PricingRow[] = []
  for (const entry of catalog?.entries ?? []) {
    seen.add(entry.id)
    rows.push(toPricingRow(resolvePrice(entry.id, manualPrices, catalog, defaults)))
  }
  for (const model of Object.keys(manualPrices)) {
    if (seen.has(model)) continue
    rows.push(toPricingRow(resolvePrice(model, manualPrices, catalog, defaults)))
  }
  rows.sort((left, right) => left.model.localeCompare(right.model))
  return rows
}

/**
 * Compute one usage accumulator's spend in USD under a profile.
 * @param usage - token totals.
 * @param profile - billing profile, USD per 1M tokens.
 * @returns the spend in USD (not rounded).
 */
export function computeCostUsd(usage: ModelUsage, profile: PricingProfile): number {
  return (
    usage.inputTokens * profile.input
    + usage.outputTokens * profile.output
    + usage.cacheReadTokens * profile.cacheRead
    + usage.cacheWriteTokens * profile.cacheWrite
  ) / 1_000_000
}
