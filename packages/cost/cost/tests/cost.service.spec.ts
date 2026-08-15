/**
 * The cost service: permanent cache-file load and first-need fetch, manual
 * refresh with last-good retention, manual overrides through the settings
 * seam and the entry config, and the whole-user spend summary across the
 * live/cached/cold/no-cache read ladders.
 */

import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createMessage } from '@deepseek-ai/dsh-llm'
import type { TokenUsage } from '@deepseek-ai/dsh-llm'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import type { Session } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { SettingsProvider, settingsNamespace } from '@deepseek-ai/dsh-settings'
import CostService from '@deepseek-ai/dsh-cost'
import type { CostSummary, PricingSnapshot } from '@deepseek-ai/dsh-cost/types'

const CATALOG_DOC = {
  models: [
    {
      id: 'deepseek/deepseek-chat',
      name: 'DeepSeek Chat',
      cost: { input: 0.27, output: 1.1, cache_read: 0.07, cache_write: 0.27 },
      pricingSource: 'https://api-docs.deepseek.com/quick_start/pricing',
    },
    {
      id: 'openai/gpt-4o',
      cost: { input: 2.5, output: 10 },
      pricingSource: 'https://platform.openai.com/docs/pricing',
    },
  ],
}

function catalogResponse(): Response {
  return new Response(JSON.stringify(CATALOG_DOC), { status: 200 })
}

let root: string | undefined
let savedHome: string | undefined
const fetches: string[] = []

function stubFetch(responses: readonly (() => Response)[]): void {
  let index = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    fetches.push(url)
    const next = responses[index++]
    if (next === undefined) throw new Error('no more stubbed catalog responses')
    return next()
  }))
}

afterEach(async () => {
  vi.unstubAllGlobals()
  fetches.length = 0
  if (savedHome !== undefined) {
    process.env.DSH_HOME = savedHome
    savedHome = undefined
  } else {
    delete process.env.DSH_HOME
  }
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

/** Point the harness home at a fresh temp directory. */
async function tempHome(): Promise<string> {
  root = await mkdtemp(join(tmpdir(), 'dsh-cost-home-'))
  savedHome = process.env.DSH_HOME
  process.env.DSH_HOME = root
  return root
}

/** In-memory settings provider: the Service Definition base class owns the behavior under test. */
class MemorySettings extends SettingsProvider {
  doc: Record<string, unknown>

  constructor(ctx: Context, doc: Record<string, unknown> = {}) {
    super(ctx)
    this.doc = doc
  }

  get writable(): boolean {
    return true
  }

  protected async load(): Promise<Record<string, unknown>> {
    return structuredClone(this.doc)
  }

  protected async persist(_ns: never, section: Record<string, unknown>): Promise<void> {
    this.doc = section
  }
}

interface HarnessOptions {
  /** Seed document for the settings provider. */
  settingsDoc?: Record<string, unknown>
  /** Entry-config prices (the composition base layer). */
  entryPrices?: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }>
  /** Whether to mount a settings provider at all. */
  withSettings?: boolean
}

async function harness(options: HarnessOptions = {}): Promise<{ ctx: Context; cost: CostService }> {
  const ctx = new Context()
  await ctx.plugin(SessionStore)
  await ctx.plugin(SessionProjectionRegistry)
  if (options.withSettings !== false) {
    await ctx.plugin(MemorySettings, options.settingsDoc ?? {})
  }
  await ctx.plugin(CostService, {
    ...options.entryPrices === undefined ? {} : { prices: options.entryPrices },
  })
  return { ctx, cost: ctx.cost }
}

/** Append one usage-bearing assistant message. */
function appendAssistant(session: Session, turn: number, step: number, model: string, usage: TokenUsage): void {
  session.append('turn/start', { turn })
  session.append('step/start', { turn, step })
  session.append('assistant/message', {
    turn,
    step,
    message: createMessage({
      role: 'assistant',
      content: [{ type: 'text', text: 'answer' }],
      source: { kind: 'model', provider: 'mock', model },
    }),
    usage,
  }, { surfaceOp: 'append', sourceEventSeqs: [] })
  session.append('step/end', { turn, step })
  session.append('turn/end', { turn, reason: { kind: 'completed' } })
}

describe('catalog cache and refresh', () => {
  it('fetches once on first need, persists the permanent cache, and reloads it without fetching', async () => {
    const home = await tempHome()
    stubFetch([catalogResponse])
    const { cost } = await harness()
    const first = await cost.pricing()
    expect(first.sourceStatus).toBe('ok')
    expect(first.fetchedAt).toBeGreaterThan(0)
    expect(first.models.map(row => row.model)).toEqual(['deepseek/deepseek-chat', 'openai/gpt-4o'])
    expect(fetches).toEqual(['https://models.dev/api.json'])
    const cachedText = await readFile(join(home, 'cost', 'models-dev.json'), 'utf8')
    expect((JSON.parse(cachedText) as { entries: unknown[] }).entries).toBeDefined()

    // A second service instance reads the permanent cache and never fetches.
    const { cost: second } = await harness()
    const reloaded = await second.pricing()
    expect(reloaded.sourceStatus).toBe('ok')
    expect(reloaded.models).toEqual(first.models)
    expect(fetches).toEqual(['https://models.dev/api.json'])
  })

  it('reports a failed first fetch and keeps serving defaults and manual rows', async () => {
    await tempHome()
    // The first stub response fails the HTTP gate.
    vi.stubGlobal('fetch', vi.fn(async () => new Response('boom', { status: 503 })))
    const { cost } = await harness({
      entryPrices: { 'my-model': { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 } },
    })
    const snapshot = await cost.pricing()
    expect(snapshot.sourceStatus).toBe('error')
    expect(snapshot.sourceError).toContain('HTTP 503')
    expect(snapshot.fetchedAt).toBeNull()
    expect(snapshot.defaults).toEqual({ input: 15, output: 75, cacheRead: 5, cacheWrite: 10 })
    expect(snapshot.models).toEqual([
      { model: 'my-model', input: 1, output: 2, cacheRead: 3, cacheWrite: 4, source: 'manual' },
    ])
  })

  it('refresh replaces the catalog and a failed refresh keeps the last good one', async () => {
    await tempHome()
    stubFetch([
      catalogResponse,
      () => new Response('later', { status: 500 }),
      () => new Response(JSON.stringify({ models: [{ id: 'new/model', cost: { input: 1, output: 2 } }] }), { status: 200 }),
    ])
    const { cost } = await harness()
    await cost.pricing()

    const failed = await cost.refresh()
    expect(failed.sourceStatus).toBe('ok')
    expect(failed.sourceError).toContain('HTTP 500')
    expect(failed.models.map(row => row.model)).toEqual(['deepseek/deepseek-chat', 'openai/gpt-4o'])

    const refreshed = await cost.refresh()
    expect(refreshed.sourceStatus).toBe('ok')
    expect(refreshed.sourceError).toBeNull()
    expect(refreshed.models.map(row => row.model)).toEqual(['new/model'])
    const cachedText = await readFile(join(root!, 'cost', 'models-dev.json'), 'utf8')
    expect(cachedText).toContain('new/model')
  })

  it('reads a corrupted cache as absent and refetches', async () => {
    const home = await tempHome()
    const { mkdir, writeFile } = await import('node:fs/promises')
    await mkdir(join(home, 'cost'), { recursive: true })
    await writeFile(join(home, 'cost', 'models-dev.json'), '{nope')
    stubFetch([catalogResponse])
    const { cost } = await harness()
    const snapshot = await cost.pricing()
    expect(snapshot.sourceStatus).toBe('ok')
    expect(snapshot.models.map(row => row.model)).toEqual(['deepseek/deepseek-chat', 'openai/gpt-4o'])
  })
})

describe('manual overrides', () => {
  it('reads the settings namespace above the entry config and reacts to removal', async () => {
    await tempHome()
    stubFetch([catalogResponse])
    const { ctx, cost } = await harness({
      entryPrices: { 'deepseek-chat': { input: 0.5, output: 2, cacheRead: 0.1, cacheWrite: 0.2 } },
    })
    await cost.pricing()
    const override = async (value: unknown): Promise<void> => {
      await ctx.settings.update(settingsNamespace('cost'), { prices: { 'deepseek-chat': value } })
    }
    const manualRow = (snapshot: PricingSnapshot) => snapshot.models.find(row => row.model === 'deepseek/deepseek-chat')

    const entryRow = manualRow(await cost.pricing())
    expect(entryRow).toMatchObject({ source: 'manual', input: 0.5, output: 2, cacheRead: 0.1, cacheWrite: 0.2 })

    await override({ input: 1, output: 2, cacheRead: 3, cacheWrite: 4 })
    const updated = manualRow(await cost.pricing())
    expect(updated).toMatchObject({ input: 1, output: 2, cacheRead: 3, cacheWrite: 4, source: 'manual' })

    // Unsetting re-inherits the composition base layer (the entry config).
    await ctx.settings.mutate(settingsNamespace('cost'), [{ op: 'unset', path: ['prices', 'deepseek-chat'] }])
    const inherited = manualRow(await cost.pricing())
    expect(inherited).toMatchObject({ source: 'manual', input: 0.5, output: 2, cacheRead: 0.1, cacheWrite: 0.2 })

    // A wholesale replace drops the user layer; the composition base remains.
    await ctx.settings.replace(settingsNamespace('cost'), {})
    const baseRow = manualRow(await cost.pricing())
    expect(baseRow).toMatchObject({ source: 'manual', input: 0.5, output: 2, cacheRead: 0.1, cacheWrite: 0.2 })

    // Without any entry base or user override the catalog row is official.
    stubFetch([catalogResponse])
    const { cost: plain } = await harness()
    await plain.pricing()
    const official = (await plain.pricing()).models.find(row => row.model === 'deepseek/deepseek-chat')
    expect(official).toMatchObject({ source: 'official', input: 0.27, output: 1.1 })
  })

  it('falls back to the entry config when no settings provider is mounted', async () => {
    await tempHome()
    stubFetch([catalogResponse])
    const { cost } = await harness({
      withSettings: false,
      entryPrices: { 'gpt-4o': { input: 9, output: 9, cacheRead: 9, cacheWrite: 9 } },
    })
    const row = (await cost.pricing()).models.find(candidate => candidate.model === 'openai/gpt-4o')
    expect(row).toMatchObject({ source: 'manual', input: 9, output: 9, cacheRead: 9, cacheWrite: 9 })
  })
})

describe('summary', () => {
  it('throws when the session-query or projection seam is absent', async () => {
    await tempHome()
    stubFetch([catalogResponse])
    const ctx = new Context()
    await ctx.plugin(CostService, {})
    await expect(ctx.cost.summary()).rejects.toThrow('session-query and session-projection')
  })

  it('aggregates live sessions, prices them, and sorts by spend', async () => {
    await tempHome()
    stubFetch([catalogResponse])
    const { ctx, cost } = await harness()
    const cheap = ctx.sessions.create(SessionId('cheap'))
    appendAssistant(cheap, 1, 1, 'deepseek-chat', { inputTokens: 100, outputTokens: 10 })
    const dear = ctx.sessions.create(SessionId('dear'))
    appendAssistant(dear, 1, 1, 'gpt-4o', { inputTokens: 1_000_000, outputTokens: 100_000 })
    const records = [
      { header: cheap.header, live: true, persisted: true },
      { header: dear.header, live: true, persisted: true },
    ]
    ctx.provide('sessionQuery', { listSessions: async () => records } as never)

    const summary = await cost.summary()
    expect(summary.rows.map(row => row.model)).toEqual(['gpt-4o', 'deepseek-chat'])
    expect(summary.rows[0]).toMatchObject({
      model: 'gpt-4o',
      inputTokens: 1_000_000,
      outputTokens: 100_000,
      calls: 1,
      source: 'official',
      costUsd: (1_000_000 * 2.5 + 100_000 * 10) / 1_000_000,
    })
    expect(summary.totals.calls).toBe(2)
    expect(summary.totals.costUsd).toBeCloseTo(
      (1_000_000 * 2.5 + 100_000 * 10 + 100 * 0.27 + 10 * 1.1) / 1_000_000,
    )
  })

  it('reads cached checkpoints for cold sessions without a cold read', async () => {
    await tempHome()
    stubFetch([catalogResponse])
    const { ctx, cost } = await harness()
    const cold = ctx.sessions.create(SessionId('cold'))
    appendAssistant(cold, 1, 1, 'deepseek-chat', { inputTokens: 40, outputTokens: 4 })
    const cachedValue = {
      models: { 'deepseek-chat': { inputTokens: 40, outputTokens: 4, cacheReadTokens: 0, cacheWriteTokens: 0, calls: 1 } },
    }
    const cachedSnapshot = vi.fn(() => ({ asOfSeq: 0, values: { usageCost: cachedValue } }))
    const coldSnapshot = vi.fn(async () => { throw new Error('unexpected cold read') })
    ctx.provide('sessionQuery', {
      listSessions: async () => [{ header: cold.header, live: false, persisted: true }],
    } as never)
    ctx.provide('sessionProjectionCache', { cachedSnapshot, coldSnapshot } as never)
    const viaCache = await cost.summary()
    expect(viaCache.rows[0]).toMatchObject({ model: 'deepseek-chat', inputTokens: 40, outputTokens: 4 })
    expect(cachedSnapshot).toHaveBeenCalled()
    expect(coldSnapshot).not.toHaveBeenCalled()
  })

  it('folds through the cache cold read when no checkpoint row exists', async () => {
    await tempHome()
    stubFetch([catalogResponse])
    const { ctx, cost } = await harness()
    const cold = ctx.sessions.create(SessionId('cold'))
    appendAssistant(cold, 1, 1, 'deepseek-chat', { inputTokens: 40, outputTokens: 4 })
    const cachedValue = {
      models: { 'deepseek-chat': { inputTokens: 40, outputTokens: 4, cacheReadTokens: 0, cacheWriteTokens: 0, calls: 1 } },
    }
    const coldService = vi.fn(async () => ({ asOfSeq: 0, values: { usageCost: cachedValue } }))
    ctx.provide('sessionQuery', {
      listSessions: async () => [{ header: cold.header, live: false, persisted: true }],
    } as never)
    ctx.provide('sessionProjectionCache', {
      cachedSnapshot: vi.fn(() => undefined),
      coldSnapshot: coldService,
    } as never)
    const viaCold = await cost.summary()
    expect(viaCold.rows[0]).toMatchObject({ model: 'deepseek-chat', inputTokens: 40 })
    expect(coldService).toHaveBeenCalled()
  })

  it('folds the stored log directly when no cache service exists', async () => {
    await tempHome()
    stubFetch([catalogResponse])
    const { ctx, cost } = await harness()
    const cold = ctx.sessions.create(SessionId('cold'))
    appendAssistant(cold, 1, 1, 'deepseek-chat', { inputTokens: 40, outputTokens: 4 })
    ctx.provide('sessionQuery', {
      listSessions: async () => [{ header: cold.header, live: false, persisted: true }],
      readSession: async () => ({ session: cold.header, events: cold.events }),
    } as never)
    const direct = await cost.summary()
    expect(direct.rows[0]).toMatchObject({ model: 'deepseek-chat', inputTokens: 40, outputTokens: 4 })
  })

  it('keeps a failing cold read uncounted and still answers the summary', async () => {
    await tempHome()
    stubFetch([catalogResponse])
    const { ctx, cost } = await harness()
    const cold = ctx.sessions.create(SessionId('cold'))
    appendAssistant(cold, 1, 1, 'deepseek-chat', { inputTokens: 40, outputTokens: 4 })
    ctx.provide('sessionQuery', {
      listSessions: async () => [{ header: cold.header, live: false, persisted: true }],
    } as never)
    ctx.provide('sessionProjectionCache', {
      cachedSnapshot: vi.fn(() => undefined),
      coldSnapshot: vi.fn(async () => { throw new Error('gone') }),
    } as never)
    const skipped = await cost.summary()
    expect(skipped.rows).toEqual([])
    expect(skipped.totals.costUsd).toBe(0)
  })

  it('merges the same model across sessions', async () => {
    await tempHome()
    stubFetch([catalogResponse])
    const { ctx, cost } = await harness()
    const first = ctx.sessions.create(SessionId('a'))
    appendAssistant(first, 1, 1, 'deepseek-chat', { inputTokens: 10, outputTokens: 1 })
    const second = ctx.sessions.create(SessionId('b'))
    appendAssistant(second, 1, 1, 'deepseek-chat', { inputTokens: 20, outputTokens: 2 })
    ctx.provide('sessionQuery', {
      listSessions: async () => [
        { header: first.header, live: true, persisted: true },
        { header: second.header, live: true, persisted: true },
      ],
    } as never)
    const summary = await cost.summary()
    expect(summary.rows).toHaveLength(1)
    expect(summary.rows[0]).toMatchObject({ model: 'deepseek-chat', inputTokens: 30, outputTokens: 3, calls: 2 })
    expect(summary.totals).toMatchObject({ inputTokens: 30, outputTokens: 3, calls: 2 })
  })

  it('types a summary row from the empty corpus', async () => {
    await tempHome()
    stubFetch([catalogResponse])
    const { ctx, cost } = await harness()
    ctx.provide('sessionQuery', { listSessions: async () => [] } as never)
    const summary: CostSummary = await cost.summary()
    expect(summary).toEqual({
      rows: [],
      totals: { costUsd: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, calls: 0 },
    })
  })
})
