// @vitest-environment jsdom
import { Context, Service } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots'
import { usePinnedBrowserLanguages } from '@deepseek-ai/dsh-client-test-runtime'
import { apply, inject, NS } from '../src/client/index.ts'
import { SkillsSettingsSection } from '../src/client/SkillsSettingsSection.tsx'
import type { SkillsSettingsFace } from '../src/client/settings-controller.ts'

usePinnedBrowserLanguages('zh-CN')
afterEach(cleanup)

const EMPTY = { system: [], user: [], workspaces: [], orphaned: [] }
type InventoryResult =
  | { readonly ok: true; readonly value: typeof EMPTY }
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }
type ClearResult =
  | { readonly ok: true; readonly value: { readonly cleared: number } }
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }

async function bench() {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const locale = new LocaleRuntime(ctx)
  ctx.provide('locale', locale)
  class RemoteService extends Service {
    constructor(serviceCtx: Context) {
      super(serviceCtx, 'remote')
    }
  }
  new RemoteService(ctx)
  const inventory = vi.fn<() => Promise<InventoryResult>>()
    .mockResolvedValue({ ok: true, value: EMPTY })
  const clearOrphanedEntries = vi.fn<() => Promise<ClearResult>>()
    .mockResolvedValue({ ok: true, value: { cleared: 0 } })
  ctx.provide('remote.skillManager', { inventory, clearOrphanedEntries })
  const scope = {
    getSnapshot: () => ({ status: 'ready', value: { entries: {} }, base: {}, user: {}, revision: 1, writable: true, mode: 'host' }),
    subscribe: vi.fn(() => () => {}),
    set: vi.fn(() => Promise.resolve()),
    unset: vi.fn(() => Promise.resolve()),
  }
  ctx.provide('settingsScope', { bind: vi.fn(() => scope) })
  return { ctx, slots: ctx.get('slots') as SlotRegistry, locale, inventory, scope }
}

function declare(slots: SlotRegistry): () => void {
  return slots.register({
    name: 'root',
    children: { 'settings.section': { kind: 'list', scope: 'root' } },
  } as never, () => null)
}

describe('ui-settings-skills browser plugin', () => {
  it('declares the services used by the settings section', () => {
    expect(inject).toEqual(['slots', 'locale', 'settingsScope', 'remote', 'remote.skillManager'])
  })

  it('registers the grouped Skills section and its business face', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()

    const entry = b.slots.entries('settings.section')[0]!
    expect(entry.component).toBe(SkillsSettingsSection)
    expect(entry.options).toMatchObject({ id: 'skills', order: 30 })
    expect(entry.locale).toBe(NS)
    expect(resolveSlotLabel(entry.options.label)).toBe('Skills 管理')

    const face = (entry.inject as unknown as () => SkillsSettingsFace)()
    // Inventory loading is mount-driven, so plugin activation alone stays idle.
    expect(b.inventory).not.toHaveBeenCalled()
    expect(face.hooks.skillSettings.getSnapshot().inventory).toEqual({ status: 'loading' })
    face.load()
    await vi.waitFor(() => { expect(b.inventory).toHaveBeenCalledOnce() })
    expect(face.hooks.skillSettings.getSnapshot()).toMatchObject({
      available: true,
      writable: true,
      inventory: { status: 'ready', value: EMPTY },
    })

    b.locale.setLocale('en')
    expect(resolveSlotLabel(b.slots.entries('settings.section')[0]!.options.label)).toBe('Skills')
    await b.ctx.fiber.dispose()
  })

  it('re-registers when the section declaration arrives late and collapses on teardown', async () => {
    const b = await bench()
    const fiber = b.ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    expect(b.slots.entries('settings.section')).toHaveLength(0)

    const stop = declare(b.slots)
    await vi.waitFor(() => { expect(b.slots.entries('settings.section')).toHaveLength(1) })
    await fiber.dispose()
    expect(b.slots.entries('settings.section')).toHaveLength(0)
    stop()
    await b.ctx.fiber.dispose()
  })
})
