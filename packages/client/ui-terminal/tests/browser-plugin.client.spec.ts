import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import InvariantRegistry from '@deepseek-ai/dsh-invariants'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import { stubSettingsScope } from '@deepseek-ai/dsh-client-test-runtime'
import { apply as applyLocale, inject as localeInject } from '@deepseek-ai/dsh-client-locale/client'
import { apply, inject } from '../src/client/index.ts'
import { apply as applyNode } from '../src/index.ts'
import * as TerminalInvariant from '../src/invariant.ts'
import { en, NS, zh } from '../src/client/locales.ts'

function entryIds(ctx: Context, name: 'sidebar.footer.action' | 'shell.overlay'): (string | undefined)[] {
  return ctx.slots.entries(name).map(entry => entry.options.id)
}

/** Boot the browser half over the root overlay slot and the real locale/slot services. */
async function bench(): Promise<{ ctx: Context; fiber: ReturnType<Context['plugin']> }> {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  ctx.slots.register({
    name: 'root',
    children: {
      'sidebar.footer.action': { kind: 'list', scope: 'root' },
      'shell.overlay': { kind: 'list', scope: 'root' },
    },
  } as never, () => null)
  ctx.provide('sessions', {})
  ctx.provide('connection', {
    api: { settings: {} },
    isLoopback: true,
    rpc: { call: async () => ({ ok: false, error: { code: 'internal', message: 'test', details: {} } }) },
  } as never)
  ctx.provide('remote', { $on: () => () => {} } as never)
  ctx.provide('settingsScope', { bind: () => stubSettingsScope().scope } as never)
  await ctx.plugin({ inject: localeInject, apply: applyLocale }).await()
  ctx.locale.setLocale('zh')
  const fiber = ctx.plugin({ inject: [...inject], apply })
  await fiber.await()
  return { ctx, fiber }
}

describe('ui-terminal browser half', () => {
  it('declares the connection, slot, and locale services it binds', () => {
    expect(inject).toEqual(['connection', 'slots', 'locale'])
  })

  it('registers the root overlay and removes it with the fiber', async () => {
    const { ctx, fiber } = await bench()
    expect(entryIds(ctx, 'sidebar.footer.action')).toEqual([])
    expect(entryIds(ctx, 'shell.overlay')).toContain('terminal')
    await fiber.dispose()
    expect(entryIds(ctx, 'sidebar.footer.action')).toEqual([])
    expect(entryIds(ctx, 'shell.overlay')).not.toContain('terminal')
  })

  it('registers bilingual terminal copy under its namespace', async () => {
    const { ctx, fiber } = await bench()
    const translate = ctx.locale.bind(NS)
    expect(translate('title')).toBe(zh.title)
    ctx.locale.setLocale('en')
    expect(translate('title')).toBe(en.title)
    await fiber.dispose()
    expect(translate('title')).not.toBe(en.title)
  })

  it('keeps dictionary keys identical', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort())
  })
})

describe('ui-terminal node half', () => {
  it('contributes no host behavior', () => {
    expect(applyNode).not.toThrow()
  })
})

describe('ui-terminal invariant companion', () => {
  it('reserves package ownership under its declared companion name', async () => {
    const ctx = new Context()
    await ctx.plugin(InvariantRegistry, { enabled: true })
    const fiber = ctx.plugin(TerminalInvariant)
    await fiber.await()
    expect(TerminalInvariant.name).toBe('client-ui-terminal-invariant')
    expect(TerminalInvariant.inject).toEqual(['invariants'])
    await fiber.dispose()
  })
})
