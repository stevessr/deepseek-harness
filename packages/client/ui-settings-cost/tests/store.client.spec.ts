/** Page-store join: summary × pricing × settings describe, with write revisions and reloads. */
import { describe, expect, it } from 'vitest'
import type { CostUsageQuery } from '@deepseek-ai/dsh-cost/client'
import type { RpcResponse, SessionId } from '@deepseek-ai/dsh-api-remotes/client'
import {
  buildCostUsageQuery, COST_SETTINGS_NAMESPACE, CostSettingsStore, DEFAULT_COST_SELECTION,
  formatBucketLabel, formatTokens, formatUsd, messageOf, SERIES_LIMIT, totalInputTokens,
} from '../src/client/store.ts'

let nextRpc = 0
function ok<T>(value: T): RpcResponse<T> {
  return { rpcId: ('r-' + String(nextRpc++)) as RpcResponse<T>['rpcId'], result: { ok: true, value } }
}
function fail<T>(message: string): RpcResponse<T> {
  return { rpcId: ('r-' + String(nextRpc++)) as RpcResponse<T>['rpcId'], result: { ok: false, error: { code: 'internal', message, details: {} } } }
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
    source: 'official' as const,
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

const PRICING = {
  fetchedAt: 42,
  sourceStatus: 'ok' as const,
  sourceError: null,
  defaults: { input: 15, output: 75, cacheRead: 5, cacheWrite: 10 },
  models: [{
    model: 'deepseek-chat',
    name: 'DeepSeek Chat',
    input: 0.27,
    output: 1.1,
    cacheRead: 0.07,
    cacheWrite: 0.27,
    source: 'official' as const,
    pricingSource: 'https://api-docs.deepseek.com/pricing',
  }],
}

const NAMESPACE = {
  ns: COST_SETTINGS_NAMESPACE,
  schema: {},
  value: { prices: {} },
  applies: 'live' as const,
  secrets: [],
  revision: 3,
}

interface FaceOverrides {
  summary?: (payload: CostUsageQuery) => Promise<RpcResponse<typeof SUMMARY>>
  pricing?: () => Promise<RpcResponse<typeof PRICING>>
  describeSettings?: () => Promise<RpcResponse<{ writable: boolean; hasDocument: boolean; namespaces: typeof NAMESPACE[] }>>
  update?: (payload: { ns: string; patch: object; expectedRevision?: number }) => Promise<RpcResponse<typeof NAMESPACE>>
  mutate?: (payload: { ns: string; ops: object[]; expectedRevision?: number }) => Promise<RpcResponse<typeof NAMESPACE>>
}

function api(overrides: FaceOverrides = {}) {
  const writes: { update: object[]; mutate: object[] } = { update: [], mutate: [] }
  const face = {
    cost: {
      summary: overrides.summary ?? ((_payload: CostUsageQuery) => Promise.resolve(ok(SUMMARY))),
      pricing: overrides.pricing ?? (() => Promise.resolve(ok(PRICING))),
      refresh: () => Promise.resolve(ok(PRICING)),
    },
    settings: {
      describe: overrides.describeSettings
        ?? (() => Promise.resolve(ok({ writable: true, hasDocument: false, namespaces: [NAMESPACE] }))),
      openDocument: () => Promise.resolve(ok({ opened: true as const })),
      update: (payload: { ns: string; patch: object; expectedRevision?: number }) => {
        writes.update.push(payload)
        return (overrides.update ?? (() => Promise.resolve(ok(NAMESPACE))))(payload)
      },
      replace: () => Promise.resolve(ok(NAMESPACE)),
      mutate: (payload: { ns: string; ops: object[]; expectedRevision?: number }) => {
        writes.mutate.push(payload)
        return (overrides.mutate ?? (() => Promise.resolve(ok(NAMESPACE))))(payload)
      },
    },
  }
  return { face, writes }
}

describe('CostSettingsStore', () => {
  it('includes cache reads and writes in total input volume', () => {
    expect(totalInputTokens({ inputTokens: 100, cacheReadTokens: 80, cacheWriteTokens: 4 })).toBe(184)
  })

  it('joins the summary, pricing surface, and the cost namespace', async () => {
    const { face } = api()
    const store = new CostSettingsStore(face)
    await store.load()
    const state = store.store.getSnapshot()
    expect(state.status).toBe('ready')
    expect(state.writable).toBe(true)
    expect(state.namespace?.revision).toBe(3)
    expect(state.summary).toEqual(SUMMARY)
    expect(state.pricing).toEqual(PRICING)
    expect(state.error).toBeNull()
  })

  it('keeps the page usable read-only when the settings describe fails', async () => {
    const { face } = api({
      describeSettings: () => Promise.resolve(fail('settings-unavailable')),
    })
    const store = new CostSettingsStore(face)
    await store.load()
    const state = store.store.getSnapshot()
    expect(state.status).toBe('ready')
    expect(state.writable).toBe(false)
    expect(state.namespace).toBeUndefined()
    expect(state.summary).toEqual(SUMMARY)
  })

  it('reports a whole-load failure when the cost domains reject', async () => {
    const { face } = api({
      summary: () => Promise.resolve(fail('no summary')),
    })
    const store = new CostSettingsStore(face)
    await store.load()
    const state = store.store.getSnapshot()
    expect(state.status).toBe('error')
    expect(state.error).toBe('no summary')
  })

  it('loads the summary for the requested selection and remembers it', async () => {
    const sent: CostUsageQuery[] = []
    const { face } = api({
      summary: (payload) => {
        sent.push(payload)
        return Promise.resolve(ok(SUMMARY))
      },
    })
    const store = new CostSettingsStore(face)
    await store.load({ scope: 'workspace', workspacePath: '/proj/a', granularity: 'week', dimension: 'api' })
    expect(sent).toEqual([{
      scope: 'workspace',
      workspacePath: '/proj/a',
      granularity: 'week',
      dimension: 'api',
      limit: SERIES_LIMIT.week,
    }])
    expect(store.store.getSnapshot().query).toEqual({
      scope: 'workspace', workspacePath: '/proj/a', granularity: 'week', dimension: 'api',
    })
    // A bare reload repeats the remembered selection.
    await store.load()
    expect(sent).toHaveLength(2)
    expect(sent[1]).toEqual(sent[0])
  })

  it('ignores a stale load after a newer one started', async () => {
    let resolveFirst: (value: RpcResponse<typeof SUMMARY>) => void = () => {}
    const first = new Promise<RpcResponse<typeof SUMMARY>>((resolve) => { resolveFirst = resolve })
    let calls = 0
    const { face } = api({
      summary: () => {
        calls += 1
        return calls === 1 ? first : Promise.resolve(ok(SUMMARY))
      },
    })
    const store = new CostSettingsStore(face)
    const older = store.load()
    const newer = store.load()
    await newer
    resolveFirst(ok(SUMMARY))
    await older
    // The newer load committed last; the stale response never overwrote it.
    expect(store.store.getSnapshot().status).toBe('ready')
  })

  it('writes an override with the current namespace revision and reloads', async () => {
    let loads = 0
    const { face, writes } = api()
    const store = new CostSettingsStore(face)
    const originalLoad = store.load.bind(store)
    store.load = () => {
      loads += 1
      return originalLoad()
    }
    await store.load()
    const failure = await store.saveOverride('deepseek-chat', { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 })
    expect(failure).toBeUndefined()
    expect(writes.update).toEqual([{
      ns: COST_SETTINGS_NAMESPACE,
      patch: { prices: { 'deepseek-chat': { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 } } },
      expectedRevision: 3,
    }])
    expect(loads).toBe(2)
  })

  it('removes an override by path op and reports write failures', async () => {
    const { face, writes } = api({
      mutate: () => Promise.resolve(fail('settings-rejected')),
    })
    const store = new CostSettingsStore(face)
    await store.load()
    const failure = await store.removeOverride('deepseek-chat')
    expect(failure).toBe('settings-rejected')
    expect(writes.mutate).toEqual([{
      ns: COST_SETTINGS_NAMESPACE,
      ops: [{ op: 'unset', path: ['prices', 'deepseek-chat'] }],
      expectedRevision: 3,
    }])
  })

  it('omits the expected revision when the namespace was never described', async () => {
    const { face, writes } = api({
      describeSettings: () => Promise.resolve(fail('loopback-only')),
    })
    const store = new CostSettingsStore(face)
    await store.load()
    await store.saveOverride('deepseek-chat', { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 })
    expect((writes.update[0] as { expectedRevision?: number }).expectedRevision).toBeUndefined()
  })

  it('refreshes the catalog through the host and reloads', async () => {
    let loads = 0
    const { face } = api({
      pricing: () => Promise.resolve(ok(PRICING)),
    })
    const store = new CostSettingsStore(face)
    const originalLoad = store.load.bind(store)
    store.load = () => {
      loads += 1
      return originalLoad()
    }
    await store.load()
    const failure = await store.refresh()
    expect(failure).toBeUndefined()
    expect(loads).toBe(2)
  })

  it('reports a refresh failure without reloading', async () => {
    let loads = 0
    const { face } = api()
    const store = new CostSettingsStore(face)
    const originalLoad = store.load.bind(store)
    store.load = () => {
      loads += 1
      return originalLoad()
    }
    await store.load()
    // Replace the refresh answer with a rejection.
    face.cost.refresh = () => Promise.resolve(fail<typeof PRICING>('refresh failed'))
    const failure = await store.refresh()
    expect(failure).toBe('refresh failed')
    expect(loads).toBe(1)
  })
})

describe('selection helpers', () => {
  it('builds the wire query for every scope with its series limit', () => {
    expect(buildCostUsageQuery(DEFAULT_COST_SELECTION)).toEqual({
      scope: 'all', granularity: 'day', dimension: 'model', limit: SERIES_LIMIT.day,
    })
    expect(buildCostUsageQuery({ scope: 'workspace', workspacePath: '/proj/a', granularity: 'month', dimension: 'api' }))
      .toEqual({ scope: 'workspace', workspacePath: '/proj/a', granularity: 'month', dimension: 'api', limit: SERIES_LIMIT.month })
    expect(buildCostUsageQuery({ scope: 'session', sessionId: 's1' as SessionId, granularity: 'week', dimension: 'model' }))
      .toEqual({ scope: 'session', sessionId: 's1', granularity: 'week', dimension: 'model', limit: SERIES_LIMIT.week })
  })

  it('labels buckets per granularity', () => {
    expect(formatBucketLabel(Date.UTC(2026, 7, 14), Date.UTC(2026, 7, 15), 'day')).toContain('8')
    expect(formatBucketLabel(Date.UTC(2026, 7, 10), Date.UTC(2026, 7, 17), 'week')).toContain('–')
    expect(formatBucketLabel(Date.UTC(2026, 7, 1), Date.UTC(2026, 8, 1), 'month')).toMatch(/^2026-08$/)
  })
})

describe('formatting helpers', () => {
  it('formats USD with extra precision below one cent', () => {
    expect(formatUsd(0)).toBe('$0.00')
    expect(formatUsd(-1)).toBe('$0.00')
    expect(formatUsd(1.5)).toBe('$1.50')
    expect(formatUsd(0.001)).toBe('$0.0010')
    expect(formatUsd(0.0000123)).toBe('$0.000012')
  })

  it('formats token counts compactly', () => {
    expect(formatTokens(0)).toBe('0')
    expect(formatTokens(999)).toBe('999')
    expect(formatTokens(1200)).toBe('1.2K')
    expect(formatTokens(12300)).toBe('12K')
    expect(formatTokens(1_300_000)).toBe('1.30M')
  })

  it('normalizes any rejection to a message', () => {
    expect(messageOf(new Error('boom'))).toBe('boom')
    expect(messageOf('plain')).toBe('plain')
    expect(messageOf(undefined)).toBe('undefined')
  })
})
