/**
 * cost domain zod schemas (names derived from map keys: costSummaryRequestSchema /
 * costSummaryValueSchema / costPricing* / costRefresh*).
 */

import { z } from 'zod'
import type { RequestPayload, ResponseValue } from './rpc-map.ts'
import type { Wire } from './rpc.schema.ts'
import type { CostSummaryRow, PricingRow } from '@deepseek-ai/dsh-cost/client'

const priceSourceSchema = z.union([
  z.literal('manual'), z.literal('official'), z.literal('estimated'), z.literal('default'),
])

/** One model's token totals and spend. */
export const costSummaryRowSchema = z.object({
  model: z.string().min(1),
  inputTokens: z.number().nonnegative(),
  outputTokens: z.number().nonnegative(),
  cacheReadTokens: z.number().nonnegative(),
  cacheWriteTokens: z.number().nonnegative(),
  calls: z.number().int().nonnegative(),
  costUsd: z.number(),
  source: priceSourceSchema,
}).strict() satisfies z.ZodType<Wire<CostSummaryRow>>

/** cost.summary request payload. */
export const costSummaryRequestSchema = z.object({}) satisfies z.ZodType<Wire<RequestPayload<'cost.summary'>>>

/** cost.summary response value. */
export const costSummaryValueSchema = z.object({
  rows: z.array(costSummaryRowSchema),
  totals: z.object({
    costUsd: z.number(),
    inputTokens: z.number().nonnegative(),
    outputTokens: z.number().nonnegative(),
    cacheReadTokens: z.number().nonnegative(),
    cacheWriteTokens: z.number().nonnegative(),
    calls: z.number().int().nonnegative(),
  }).strict(),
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
