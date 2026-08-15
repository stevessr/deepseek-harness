/**
 * cost domain contract: the web face of the cost capability (ctx.cost).
 * Payloads are the cost package's JSON-safe wire types; every method reads
 * the capability at call time so a composition without it answers
 * "cost-unavailable" instead of a crashed handler.
 */

import type { RpcRequest, RpcResponse } from './rpc.ts'
import type { CostSummary, CostUsageQuery, PricingSnapshot } from '@deepseek-ai/dsh-cost/client'

/** Cost-domain unary methods (the map keys cost.* of RpcMethodMap). */
export interface CostApi {
  /**
   * Scoped usage report: one row per dimension group (provider route or
   * model id) with recorded usage across the selected scope (every session,
   * one workspace's sessions, or one session), most expensive first, plus a
   * day/week/month time series over the host's calendar days and the summed
   * totals. Prices are read at request time, so a pricing change shows on
   * the next call.
   */
  summary(request: RpcRequest<CostUsageQuery>, signal?: AbortSignal): Promise<RpcResponse<CostSummary>>

  /**
   * Current pricing surface: catalog state plus one resolved row per catalog
   * entry and manual override, each carrying its source label.
   */
  pricing(request: RpcRequest<{}>, signal?: AbortSignal): Promise<RpcResponse<PricingSnapshot>>

  /**
   * Fetch models.dev now and persist the permanent catalog cache. Responds
   * with the refreshed pricing surface; a failed fetch keeps the last good
   * catalog and reports the failure inside the snapshot.
   */
  refresh(request: RpcRequest<{}>, signal?: AbortSignal): Promise<RpcResponse<PricingSnapshot>>
}
