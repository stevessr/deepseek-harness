/**
 * The usageCost projection unit: mounting the service beside the projection
 * registry serves whole-log token totals by model folded from committed
 * assistant/message usage records; uninteresting events fold to the same
 * reference, invalid provider fields read as absent, prototype-named model
 * ids stay own-key data, and unmounting the plugin removes the key (HMR
 * safety). Direct-definition drives cover the malformed-field branches the
 * live append boundary refuses.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createMessage } from '@deepseek-ai/dsh-llm'
import type { TokenUsage } from '@deepseek-ai/dsh-llm'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import type { Session } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import CostService, { usageCostProjectionDefinition } from '@deepseek-ai/dsh-cost'
import type { UsageCostProjection } from '@deepseek-ai/dsh-cost/types'

async function harness(): Promise<{ ctx: Context; session: Session }> {
  const ctx = new Context()
  await ctx.plugin(SessionStore)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(CostService, {})
  return { ctx, session: ctx.sessions.create(SessionId('costed')) }
}

function appendAssistant(session: Session, turn: number, step: number, model: string, usage?: TokenUsage): void {
  session.append('assistant/message', {
    turn,
    step,
    message: createMessage({
      role: 'assistant',
      content: [{ type: 'text', text: 'answer' }],
      source: { kind: 'model', provider: 'mock', model },
    }),
    ...usage === undefined ? {} : { usage },
  }, { surfaceOp: 'append', sourceEventSeqs: [] })
}

/** The all-zero projection value plus per-model overrides. */
function value(models: UsageCostProjection['models'] = {}): UsageCostProjection {
  return { models }
}

describe('usageCost projection unit (registry drive)', () => {
  it('serves an empty model table on the empty log', async () => {
    const { ctx, session } = await harness()
    expect(ctx.sessionProjections.snapshot(session).values.usageCost).toEqual(value())
  })

  it('folds usage per model and notifies the change feed with each causing seq', async () => {
    const { ctx, session } = await harness()
    const changes: { value: unknown; seq: number }[] = []
    ctx.sessionProjections.onChanged((_session, key, next, seq) => {
      if (key === 'usageCost') changes.push({ value: next, seq })
    })
    session.append('turn/start', { turn: 1 })
    appendAssistant(session, 1, 1, 'deepseek-chat', {
      inputTokens: 100, outputTokens: 50, cacheReadTokens: 10, cacheWriteTokens: 20,
    })
    appendAssistant(session, 1, 2, 'deepseek-chat', { inputTokens: 25, outputTokens: 5 })
    appendAssistant(session, 1, 3, 'gpt-4o', { inputTokens: 7, outputTokens: 3, reasoningTokens: 4 })
    session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
    expect(ctx.sessionProjections.snapshot(session).values.usageCost).toEqual(value({
      'deepseek-chat': {
        inputTokens: 125, outputTokens: 55, cacheReadTokens: 10, cacheWriteTokens: 20, calls: 2,
      },
      'gpt-4o': {
        inputTokens: 7, outputTokens: 3, cacheReadTokens: 0, cacheWriteTokens: 0, calls: 1,
      },
    }))
    // Every usage-bearing assistant/message moves the fold once.
    expect(changes).toHaveLength(3)
    expect(changes[0]?.seq).toBe(session.seq - 4)
    expect(changes[2]?.value).toEqual(value({
      'deepseek-chat': {
        inputTokens: 125, outputTokens: 55, cacheReadTokens: 10, cacheWriteTokens: 20, calls: 2,
      },
      'gpt-4o': {
        inputTokens: 7, outputTokens: 3, cacheReadTokens: 0, cacheWriteTokens: 0, calls: 1,
      },
    }))
  })

  it('folds steps without usage as absent', async () => {
    const { ctx, session } = await harness()
    appendAssistant(session, 1, 1, 'a-model', undefined)
    appendAssistant(session, 1, 2, 'b-model', { inputTokens: 1, outputTokens: 1 })
    expect(ctx.sessionProjections.snapshot(session).values.usageCost).toEqual(value({
      'b-model': { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, calls: 1 },
    }))
  })

  it('unmounting the plugin removes the key', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    await ctx.plugin(SessionProjectionRegistry)
    const costFiber = await ctx.plugin(CostService, {})
    const session = ctx.sessions.create(SessionId('costed'))
    expect(ctx.sessionProjections.snapshot(session).values.usageCost).toBeDefined()
    await costFiber.dispose()
    expect(ctx.sessionProjections.snapshot(session).values.usageCost).toBeUndefined()
  })
})

describe('usageCostProjectionDefinition', () => {
  it('returns the same state reference for uninteresting events', () => {
    const state = usageCostProjectionDefinition.init()
    const event = { type: 'user/message', seq: 1, time: 1, data: { message: { role: 'user', content: [] }, source: { kind: 'user' } } }
    expect(usageCostProjectionDefinition.apply(state, event as never)).toBe(state)
  })

  it('guards invalid provider fields and folds them as absent', () => {
    const message = createMessage({
      role: 'assistant',
      content: [],
      source: { kind: 'model', provider: 'mock', model: 'b-model' },
    })
    const forged = {
      type: 'assistant/message',
      seq: 1,
      time: 1,
      data: {
        turn: 1,
        step: 1,
        message,
        usage: { inputTokens: Number.NaN, outputTokens: -3, cacheReadTokens: Infinity, cacheWriteTokens: 4 },
      },
    }
    const state = usageCostProjectionDefinition.apply(usageCostProjectionDefinition.init(), forged as never)
    expect(usageCostProjectionDefinition.view(state)).toEqual(value({
      'b-model': { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 4, calls: 1 },
    }))
  })

  it('skips a message whose usage field is absent', () => {
    const message = createMessage({
      role: 'assistant',
      content: [],
      source: { kind: 'model', provider: 'mock', model: 'm' },
    })
    const forged = { type: 'assistant/message', seq: 1, time: 1, data: { turn: 1, step: 1, message } }
    const state = usageCostProjectionDefinition.apply(usageCostProjectionDefinition.init(), forged as never)
    expect(usageCostProjectionDefinition.view(state)).toEqual(value())
  })

  it('keeps prototype-named model ids as own-key fold data', () => {
    const message = createMessage({
      role: 'assistant',
      content: [],
      source: { kind: 'model', provider: 'mock', model: '__proto__' },
    })
    const forged = {
      type: 'assistant/message',
      seq: 1,
      time: 1,
      data: { turn: 1, step: 1, message, usage: { inputTokens: 9, outputTokens: 1 } },
    }
    const state = usageCostProjectionDefinition.apply(usageCostProjectionDefinition.init(), forged as never)
    const models = state.models as Record<string, unknown>
    expect(Object.hasOwn(models, '__proto__')).toBe(true)
    expect(models['__proto__']).toEqual({
      inputTokens: 9, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, calls: 1,
    })
    // The next fold reads the own property, never an inherited value.
    const again = usageCostProjectionDefinition.apply(state, {
      ...forged,
      data: { ...forged.data, usage: { inputTokens: 1, outputTokens: 0 } },
    } as never)
    expect((again.models as Record<string, unknown>)['__proto__']).toEqual({
      inputTokens: 10, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, calls: 2,
    })
  })

  it('rejects malformed wire values through its schema', () => {
    expect(() => usageCostProjectionDefinition.schema.parse({ models: { m: { inputTokens: -1 } } })).toThrow()
  })
})
