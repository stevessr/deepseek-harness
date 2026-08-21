/** Cost section registration: slot declaration injection and the locale-following label thunk. */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import { apply, inject, refreshIfLoaded } from '@deepseek-ai/dsh-client-ui-settings-cost/client'
import { CostSection } from '../src/client/CostSection.tsx'
import { CostSettingsStore } from '../src/client/store.ts'

async function bench(isLoopback = true) {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('zh')
  ctx.provide('locale', locale)
  new TestRemote(ctx)
  ctx.provide('connection', { api: {}, isLoopback, canManageHost: isLoopback } as never)
  return { ctx, slots: ctx.get('slots') as SlotRegistry, locale }
}

function declare(slots: SlotRegistry): void {
  slots.register({
    name: 'root',
    children: {
      'settings.section': { kind: 'list', scope: 'root' },
    },
  } as never, () => null)
}

describe('ui-settings-cost apply', () => {
  it('declares the services it uses', () => {
    expect(inject).toEqual(['slots', 'locale', 'connection', 'remote'])
  })

  it('registers the cost nav entry for declarations before or after apply', async () => {
    const before = await bench()
    declare(before.slots)
    await before.ctx.plugin({ inject: [...inject], apply }).await()
    const entry = before.slots.entries('settings.section')[0]!
    expect(entry.component).toBe(CostSection)
    expect(entry.options).toMatchObject({ id: 'cost', order: 20 })
    // The nav label is a locale-following thunk; owners resolve at read time.
    expect(resolveSlotLabel(entry.options.label)).toBe('费用')
    const injected = (
      entry.inject as unknown as () => import('../src/client/CostSection.tsx').CostSectionInjected
    )()
    expect(injected.controller).toBeInstanceOf(CostSettingsStore)
    expect(injected.hooks.snapshot).toBe(injected.controller.store)

    const after = await bench()
    await after.ctx.plugin({ inject: [...inject], apply }).await()
    declare(after.slots)
    expect(after.slots.entries('settings.section')[0]?.options.id).toBe('cost')
  })

  it('reloads only a loaded page on pushed invalidations', async () => {
    const { ctx } = await bench()
    await ctx.plugin({ inject: [...inject], apply }).await()
    const controller = new CostSettingsStore({} as never)
    let loads = 0
    const original = controller.load.bind(controller)
    controller.load = () => {
      loads += 1
      return original()
    }
    // An unopened page stays idle and never fetches.
    refreshIfLoaded(controller)
    expect(loads).toBe(0)
    // Once loaded, pushed invalidations refetch.
    controller.store.update((s) => { s.status = 'ready' })
    refreshIfLoaded(controller)
    expect(loads).toBe(1)
  })
})
