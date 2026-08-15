/**
 * The usageCost projection unit: a pure fold of committed assistant/message
 * usage records into whole-log token totals by model. The usage record
 * travels on the assembled assistant message (the committed-step accounting
 * position the token-meter also anchors on), so completed steps with
 * provider accounting land exactly once; steps whose adapter reported no
 * usage contribute nothing.
 *
 * @module @deepseek-ai/dsh-cost/projection
 */

import { z } from 'zod'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import type { ModelUsage, UsageCostProjection } from './types.ts'

/** Accumulated whole-log totals for one model (the projection state shape). */
interface ModelUsageAccumulator extends ModelUsage {}

/** Per-model accumulator state; plain JSON per the unit contract. */
interface UsageCostState {
  models: Record<string, ModelUsageAccumulator>
}

/** Zero accumulator reused as a fold base (never aliased outward). */
const ZERO: ModelUsageAccumulator = Object.freeze({
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  calls: 0,
})

const modelUsageSchema = z.object({
  inputTokens: z.number().nonnegative(),
  outputTokens: z.number().nonnegative(),
  cacheReadTokens: z.number().nonnegative(),
  cacheWriteTokens: z.number().nonnegative(),
  calls: z.number().int().nonnegative(),
}).strict()

const usageCostSchema = z.object({
  models: z.record(z.string(), modelUsageSchema),
}).strict()

/**
 * Provider-reported token count; invalid values fold as absent (zero).
 * @param value - one usage field from the provider.
 * @returns the guarded count.
 */
function guardedTokens(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

/** The usageCost unit registered on ctx.sessionProjections (exported for the unit spec). */
export const usageCostProjectionDefinition: ProjectionDefinition<'usageCost', UsageCostState> = {
  key: 'usageCost',
  schema: usageCostSchema,
  init: () => ({ models: {} }),
  apply(state, event) {
    // Every uninteresting event returns the same reference (Object.is gates the change feed).
    if (event.type !== 'assistant/message') return state
    const usage = event.data.usage
    if (usage === undefined) return state
    const model = event.data.message.source.model
    // Own-key check: the model id is provider-minted (untrusted string), so a
    // prototype key name ("__proto__", "constructor") must read as absent
    // rather than as an inherited value.
    const previous = Object.hasOwn(state.models, model) ? state.models[model] : undefined
    const base = previous ?? ZERO
    const merged: ModelUsageAccumulator = {
      inputTokens: base.inputTokens + guardedTokens(usage.inputTokens),
      outputTokens: base.outputTokens + guardedTokens(usage.outputTokens),
      cacheReadTokens: base.cacheReadTokens + guardedTokens(usage.cacheReadTokens),
      cacheWriteTokens: base.cacheWriteTokens + guardedTokens(usage.cacheWriteTokens),
      calls: base.calls + 1,
    }
    return { ...state, models: { ...state.models, [model]: merged } }
  },
  view: state => ({ models: state.models }) satisfies UsageCostProjection,
  stateVersion: 1,
}
