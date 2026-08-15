/**
 * The cost RPC domain over createApiProxy: passthrough of the capability's
 * pricing/summary/refresh answers, the cost-unavailable refusal without the
 * service, business-failure mapping, and the handler-level dispatch through
 * toFetchHandler.
 */

import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import SessionStore from '@deepseek-ai/dsh-session'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import UserQuestionService from '@deepseek-ai/dsh-user-questions'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import type { RpcRequest } from '../src/api/index.ts'
import { RpcId } from '../src/api/rpc.ts'
import { createApiProxy } from '../src/api-proxy.ts'
import { toFetchHandler } from '../src/fetch/handler.ts'

/** The standard host stack createApiProxy initializes against. */
async function harness(): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(SessionStore)
  await ctx.plugin(SystemPrompt, { persona: '' })
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(UserQuestionService)
  await ctx.plugin(AgentRegistry)
  return ctx
}

let nextRpc = 1
function request<P>(payload: P): RpcRequest<P> {
  return { rpcId: RpcId('cost-' + String(nextRpc++)), payload }
}

const DEFAULTS = { defaultModelSelection: () => ({ provider: 'p', model: 'm' }), cwd: '/tmp' }

const SNAPSHOT = {
  fetchedAt: 42,
  sourceStatus: 'ok',
  sourceError: null,
  defaults: { input: 15, output: 75, cacheRead: 5, cacheWrite: 10 },
  models: [{
    model: 'deepseek-chat',
    name: 'DeepSeek Chat',
    input: 0.27,
    output: 1.1,
    cacheRead: 0.07,
    cacheWrite: 0.27,
    source: 'official',
    pricingSource: 'https://api-docs.deepseek.com/pricing',
  }],
}

const SUMMARY = {
  rows: [{
    key: 'deepseek-chat',
    inputTokens: 100,
    outputTokens: 10,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    calls: 1,
    costUsd: 0.000038,
    source: 'official',
  }],
  buckets: [{
    start: 1_750_000_000_000,
    end: 1_750_086_400_000,
    groups: [{
      key: 'deepseek-chat',
      inputTokens: 100,
      outputTokens: 10,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      calls: 1,
      costUsd: 0.000038,
    }],
    totals: {
      costUsd: 0.000038,
      inputTokens: 100,
      outputTokens: 10,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      calls: 1,
    },
  }],
  totals: {
    costUsd: 0.000038,
    inputTokens: 100,
    outputTokens: 10,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    calls: 1,
  },
}

const SUMMARY_QUERY = { scope: 'all', granularity: 'day', dimension: 'model' } as const

interface CostDouble {
  summary: ReturnType<typeof vi.fn>
  pricing: ReturnType<typeof vi.fn>
  refresh: ReturnType<typeof vi.fn>
}

function costDouble(overrides: Partial<CostDouble> = {}): CostDouble {
  return {
    summary: vi.fn(async () => SUMMARY),
    pricing: vi.fn(async () => SNAPSHOT),
    refresh: vi.fn(async () => SNAPSHOT),
    ...overrides,
  }
}

function proxy(ctx: Context) {
  return createApiProxy(ctx, DEFAULTS)
}

describe('cost RPC domain', () => {
  it('passes pricing, summary, and refresh through the cost capability', async () => {
    const ctx = await harness()
    const double = costDouble()
    ctx.provide('cost', double as never)
    const api = proxy(ctx).cost

    const summary = await api.summary(request(SUMMARY_QUERY), undefined)
    expect(summary.result.ok).toBe(true)
    if (summary.result.ok) expect(summary.result.value).toEqual(SUMMARY)
    expect(double.summary).toHaveBeenCalledWith(SUMMARY_QUERY, undefined)
    expect(double.summary).toHaveBeenCalledTimes(1)

    const pricing = await api.pricing(request({}), undefined)
    expect(pricing.result.ok).toBe(true)
    if (pricing.result.ok) expect(pricing.result.value).toEqual(SNAPSHOT)

    const refresh = await api.refresh(request({}), undefined)
    expect(refresh.result.ok).toBe(true)
    if (refresh.result.ok) expect(refresh.result.value).toEqual(SNAPSHOT)
  })

  it('refuses with cost-unavailable when the capability is not composed', async () => {
    const api = proxy(await harness()).cost
    for (const response of [
      await api.summary(request(SUMMARY_QUERY), undefined),
      await api.pricing(request({}), undefined),
      await api.refresh(request({}), undefined),
    ]) {
      expect(response.result.ok).toBe(false)
      if (!response.result.ok) {
        expect(response.result.error.code).toBe('cost-unavailable')
        expect(response.result.error.message).toContain('@deepseek-ai/dsh-cost')
      }
    }
  })

  it('maps a business summary failure onto cost-unavailable', async () => {
    const ctx = await harness()
    ctx.provide('cost', costDouble({
      summary: vi.fn(async () => { throw new Error('boom') }),
    }) as never)
    const response = await proxy(ctx).cost.summary(request(SUMMARY_QUERY), undefined)
    expect(response.result.ok).toBe(false)
    if (!response.result.ok) {
      expect(response.result.error.code).toBe('cost-unavailable')
      expect(response.result.error.message).toContain('boom')
    }
  })
})

describe('cost handler dispatch', () => {
  it('routes cost.summary through the fetch carrier', async () => {
    const ctx = await harness()
    const double = costDouble()
    ctx.provide('cost', double as never)
    const handler = toFetchHandler(proxy(ctx))
    const response = await handler.fetch(new URL('http://dsh.internal/api/cost.summary'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        type: 'client-request',
        rpcId: 'cost-r-1',
        method: 'cost.summary',
        payload: SUMMARY_QUERY,
      }),
    })
    expect(response.status).toBe(200)
    const body = await response.json() as {
      type: string
      rpcId: string
      result: { ok: boolean; value?: unknown; error?: { code: string } }
    }
    expect(body.type).toBe('server-response')
    expect(body.rpcId).toBe('cost-r-1')
    expect(body.result.ok).toBe(true)
    expect(body.result.value).toEqual(SUMMARY)
  })

  it('rejects a mismatched method with bad-request', async () => {
    const ctx = await harness()
    ctx.provide('cost', costDouble() as never)
    const handler = toFetchHandler(proxy(ctx))
    const response = await handler.fetch(new URL('http://dsh.internal/api/cost.summary'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        type: 'client-request',
        rpcId: 'cost-r-2',
        method: 'cost.pricing',
        payload: {},
      }),
    })
    const body = await response.json() as { result: { error: { code: string } } }
    expect(body.result.error.code).toBe('bad-request')
  })

  it('rejects a workspace scope missing its path with bad-request', async () => {
    const ctx = await harness()
    ctx.provide('cost', costDouble() as never)
    const handler = toFetchHandler(proxy(ctx))
    const response = await handler.fetch(new URL('http://dsh.internal/api/cost.summary'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        type: 'client-request',
        rpcId: 'cost-r-3',
        method: 'cost.summary',
        payload: { scope: 'workspace', granularity: 'day', dimension: 'model' },
      }),
    })
    const body = await response.json() as { result: { error: { code: string } } }
    expect(body.result.error.code).toBe('bad-request')
  })
})
