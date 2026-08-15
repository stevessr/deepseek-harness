/**
 * cost domain zod schemas (names derived from map keys: costSummaryRequestSchema /
 * costSummaryValueSchema / costPricing* / costRefresh*). The summary query is
 * a discriminated union over the scope: "all" takes no target, "workspace"
 * requires the directory path, "session" requires the session id (the one
 * brand cast point this domain reuses from sessions.schema).
 */

import { z } from 'zod'
import type { RequestPayload, ResponseValue } from './rpc-map.ts'
import type { Wire } from './rpc.schema.ts'
import { sessionIdSchema } from './sessions.schema.ts'
import type { CostSummaryRow, PricingRow } from '@deepseek-ai/dsh-cost/client'

const priceSourceSchema = z.union([
  z.literal('manual'), z.literal('official'), z.literal('estimated'), z.literal('default'),
])

const granularitySchema = z.union([z.literal('day'), z.literal('week'), z.literal('month')])
const dimensionSchema = z.union([z.literal('api'), z.literal('model')])

const tokenFields = {
  inputTokens: z.number().nonnegative(),
  outputTokens: z.number().nonnegative(),
  cacheReadTokens: z.number().nonnegative(),
  cacheWriteTokens: z.number().nonnegative(),
  calls: z.number().int().nonnegative(),
}

/** Summed usage and spend (bucket or whole-report totals). */
const costUsageTotalsSchema = z.object({
  costUsd: z.number(),
  ...tokenFields,
}).strict()

/** One dimension group inside one series bucket. */
const costSeriesGroupSchema = z.object({
  key: z.string().min(1),
  costUsd: z.number(),
  ...tokenFields,
}).strict()

/** One time bucket of the usage series. */
const costSeriesBucketSchema = z.object({
  start: z.number().int(),
  end: z.number().int(),
  groups: z.array(costSeriesGroupSchema),
  totals: costUsageTotalsSchema,
}).strict()

/** One dimension-group row of the whole-scope usage table. */
export const costSummaryRowSchema = z.object({
  key: z.string().min(1),
  costUsd: z.number(),
  source: priceSourceSchema.optional(),
  ...tokenFields,
}).strict() satisfies z.ZodType<Wire<CostSummaryRow>>

/** The shared series query fields (scope targets ride the union arms). */
const summaryQueryBase = {
  granularity: granularitySchema,
  dimension: dimensionSchema,
  limit: z.number().int().min(1).max(3660).optional(),
}

/** cost.summary request payload: a scope union with its required target. */
export const costSummaryRequestSchema = z.discriminatedUnion('scope', [
  z.object({ scope: z.literal('all'), ...summaryQueryBase }).strict(),
  z.object({ scope: z.literal('workspace'), workspacePath: z.string().min(1), ...summaryQueryBase }).strict(),
  z.object({ scope: z.literal('session'), sessionId: sessionIdSchema, ...summaryQueryBase }).strict(),
]) satisfies z.ZodType<Wire<RequestPayload<'cost.summary'>>>

/** cost.summary response value. */
export const costSummaryValueSchema = z.object({
  rows: z.array(costSummaryRowSchema),
  buckets: z.array(costSeriesBucketSchema),
  totals: costUsageTotalsSchema,
}).strict() satisfies z.ZodType<Wire<ResponseValue<'cost.summary'>>>

/** One resolved price row. */
export const costPricingRowSchema = z.object({
  model: z.string().min(1),
  name: z.string().optional(),
  input: z.number().nonnegative(),
  output: z.number().nonnegative(),
  cacheRead: z.number().nonnegative(),
  cacheWrite: z.number().nonnegative(),
  source: priceSourceSchema,
  pricingSource: z.string().optional(),
}).strict() satisfies z.ZodType<Wire<PricingRow>>

/** cost.pricing request payload. */
export const costPricingRequestSchema = z.object({}) satisfies z.ZodType<Wire<RequestPayload<'cost.pricing'>>>

/** cost.pricing response value. */
export const costPricingValueSchema = z.object({
  fetchedAt: z.number().nullable(),
  sourceStatus: z.union([z.literal('ok'), z.literal('error')]),
  sourceError: z.string().nullable(),
  defaults: z.object({
    input: z.number().nonnegative(),
    output: z.number().nonnegative(),
    cacheRead: z.number().nonnegative(),
    cacheWrite: z.number().nonnegative(),
  }).strict(),
  models: z.array(costPricingRowSchema),
}).strict() satisfies z.ZodType<Wire<ResponseValue<'cost.pricing'>>>

/** cost.refresh request payload. */
export const costRefreshRequestSchema = z.object({}) satisfies z.ZodType<Wire<RequestPayload<'cost.refresh'>>>

/** cost.refresh response value (the refreshed pricing surface). */
export const costRefreshValueSchema = costPricingValueSchema satisfies z.ZodType<Wire<ResponseValue<'cost.refresh'>>>
