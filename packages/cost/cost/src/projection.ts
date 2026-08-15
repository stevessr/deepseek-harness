/**
 * The usageCost projection unit: a pure fold of committed assistant/message
 * usage records into whole-log token totals by model plus per-host-calendar-
 * day splits. The usage record travels on the assembled assistant message
 * (the committed-step accounting position the token-meter also anchors on),
 * so completed steps with provider accounting land exactly once; steps whose
 * adapter reported no usage contribute nothing. Day buckets follow the host
 * machine's calendar so the spend summary can group them into day, week, or
 * month series without re-reading session logs.
 *
 * @module @deepseek-ai/dsh-cost/projection
 */

import { z } from 'zod'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import { dayKeyOf } from './calendar.ts'
import type { ModelUsage, UsageCostProjection } from './types.ts'

/** Accumulated whole-log accounting for one model (the projection state shape). */
interface ModelUsageAccumulator extends ModelUsage {
  /** Provider route that produced the model's messages (first occurrence wins). */
  provider: string
  /** Per-host-calendar-day usage, keyed "YYYY-MM-DD". */
  days: Record<string, ModelUsage>
}

/** Per-model accumulator state; plain JSON per the unit contract. */
interface UsageCostState {
  models: Record<string, ModelUsageAccumulator>
}

/** Zero day/totals accumulator reused as a fold base (never aliased outward). */
const ZERO: ModelUsage = Object.freeze({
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

const usageCostModelSchema = modelUsageSchema.extend({
  provider: z.string(),
  days: z.record(z.string(), modelUsageSchema),
}).strict()

const usageCostSchema = z.object({
  models: z.record(z.string(), usageCostModelSchema),
}).strict()

/**
 * Provider-reported token count; invalid values fold as absent (zero).
 * @param value - one usage field from the provider.
 * @returns the guarded count.
 */
function guardedTokens(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

/** One usage record's guarded token fields. */
function tokensOf(usage: { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheWriteTokens?: number }): ModelUsage {
  return {
    inputTokens: guardedTokens(usage.inputTokens),
    outputTokens: guardedTokens(usage.outputTokens),
    cacheReadTokens: guardedTokens(usage.cacheReadTokens),
    cacheWriteTokens: guardedTokens(usage.cacheWriteTokens),
    calls: 1,
  }
}

/** Add one usage record onto a totals base. */
function addUsage(base: ModelUsage, step: ModelUsage): ModelUsage {
  return {
    inputTokens: base.inputTokens + step.inputTokens,
    outputTokens: base.outputTokens + step.outputTokens,
    cacheReadTokens: base.cacheReadTokens + step.cacheReadTokens,
    cacheWriteTokens: base.cacheWriteTokens + step.cacheWriteTokens,
    calls: base.calls + step.calls,
  }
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
    const source = event.data.message.source
    const model = source.model
    const step = tokensOf(usage)
    // Own-key check: the model id is provider-minted (untrusted string), so a
    // prototype key name ("__proto__", "constructor") must read as absent
    // rather than as an inherited value.
    const previous = Object.hasOwn(state.models, model) ? state.models[model] : undefined
    // An unreadable timestamp folds onto the epoch day; day keys are
    // calendar-date strings, never prototype names.
    const dayKey = Number.isFinite(event.time) && event.time >= 0 ? dayKeyOf(event.time) : dayKeyOf(0)
    const dayBase = previous === undefined ? undefined
      : (Object.hasOwn(previous.days, dayKey) ? previous.days[dayKey] : undefined)
    const mergedDay = addUsage(dayBase ?? ZERO, step)
    const merged: ModelUsageAccumulator = {
      ...addUsage(previous ?? ZERO, step),
      provider: previous?.provider ?? source.provider,
      days: { ...previous?.days, [dayKey]: mergedDay },
    }
    return { ...state, models: { ...state.models, [model]: merged } }
  },
  view: state => ({ models: state.models }) satisfies UsageCostProjection,
  stateVersion: 2,
}
