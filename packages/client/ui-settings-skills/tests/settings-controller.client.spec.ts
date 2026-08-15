import { describe, expect, it, vi } from 'vitest'
import { SkillsSettingsController } from '../src/client/settings-controller.ts'
import type { SkillManagerInventory } from '@deepseek-ai/dsh-api-remotes/client'

type Result =
  | { readonly ok: true; readonly value: SkillManagerInventory }
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }

type ClearResult =
  | { readonly ok: true; readonly value: { readonly cleared: number } }
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }

const INVENTORY: SkillManagerInventory = { system: [], user: [], workspaces: [], orphaned: [] }

function scope(value: unknown, options: { writable?: boolean; status?: 'loading' | 'ready' | 'unavailable' } = {}) {
  let snapshot = {
    status: options.status ?? 'ready' as const,
    value,
    base: {},
    user: {},
    revision: 1,
    writable: options.writable ?? true,
    mode: 'host' as const,
  }
  const listeners = new Set<() => void>()
  const set = vi.fn(async (_field: string, next: unknown) => {
    snapshot = { ...snapshot, value: { entries: next as Record<string, never> }, revision: snapshot.revision + 1 }
    for (const listener of listeners) listener()
  })
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    set,
    unset: vi.fn(async () => {}),
  }
}

function remote(options: {
  inventory?: ReturnType<typeof vi.fn<() => Promise<Result>>>
  clearOrphanedEntries?: ReturnType<typeof vi.fn<() => Promise<ClearResult>>>
} = {}) {
  return {
    inventory: options.inventory ?? vi.fn<() => Promise<Result>>().mockResolvedValue({ ok: true, value: INVENTORY }),
    clearOrphanedEntries: options.clearOrphanedEntries
      ?? vi.fn<() => Promise<ClearResult>>().mockResolvedValue({ ok: true, value: { cleared: 0 } }),
  }
}

describe('SkillsSettingsController error and guard paths', () => {
  it('treats malformed settings values as no overrides', () => {
    const controller = new SkillsSettingsController(scope([{ entries: null }]) as never, remote())
    expect(controller.inject().hooks.skillSettings.getSnapshot().modes).toEqual({})
  })

  it('stays idle until the section mount drives the load', async () => {
    const inventory = vi.fn<() => Promise<Result>>().mockResolvedValue({ ok: true, value: INVENTORY })
    const controller = new SkillsSettingsController(scope({}) as never, remote({ inventory }))
    const state = () => controller.inject().hooks.skillSettings.getSnapshot()

    expect(state().inventory).toEqual({ status: 'loading' })
    expect(inventory).not.toHaveBeenCalled()
    controller.inject().load()
    await vi.waitFor(() => { expect(state().inventory.status).toBe('ready') })
    expect(inventory).toHaveBeenCalledTimes(1)
  })

  it('moves inventory to error for a rejected remote and recovers on retry', async () => {
    const inventory = vi.fn<() => Promise<Result>>()
      .mockResolvedValueOnce({ ok: false, error: { code: 'remote', message: 'down' } })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ ok: true, value: INVENTORY })
    const controller = new SkillsSettingsController(scope({}) as never, remote({ inventory }))
    const state = () => controller.inject().hooks.skillSettings.getSnapshot()

    controller.inject().load()
    await vi.waitFor(() => { expect(state().inventory.status).toBe('error') })
    controller.inject().load()
    await vi.waitFor(() => { expect(state().inventory.status).toBe('error') })
    expect(inventory).toHaveBeenCalledTimes(2)

    controller.inject().load()
    await vi.waitFor(() => { expect(state().inventory.status).toBe('ready') })
    expect(inventory).toHaveBeenCalledTimes(3)
  })

  it('ignores writes while saving, when unavailable, and when read-only', async () => {
    const settings = scope({})
    let release: (() => void) | undefined
    settings.set.mockImplementation(() => new Promise<void>((resolve) => { release = resolve }))
    const controller = new SkillsSettingsController(settings as never, remote())
    const face = controller.inject()

    face.setMode('a', 'name')
    await vi.waitFor(() => { expect(settings.set).toHaveBeenCalledTimes(1) })
    face.setMode('b', 'hidden')
    expect(settings.set).toHaveBeenCalledTimes(1)
    release?.()
    await vi.waitFor(() => { expect(controller.inject().hooks.skillSettings.getSnapshot().saving).toBe(false) })

    const readOnly = scope({}, { writable: false })
    const readOnlyController = new SkillsSettingsController(readOnly as never, remote())
    readOnlyController.inject().setMode('a', 'name')
    expect(readOnly.set).not.toHaveBeenCalled()

    const unavailable = scope({}, { status: 'unavailable' })
    const unavailableController = new SkillsSettingsController(unavailable as never, remote())
    unavailableController.inject().setMode('a', 'name')
    expect(unavailable.set).not.toHaveBeenCalled()
  })

  it('marks a failed settings write', async () => {
    const settings = scope({})
    settings.set.mockRejectedValueOnce(new Error('conflict'))
    const controller = new SkillsSettingsController(settings as never, remote())
    controller.inject().setMode('a', 'hidden')
    await vi.waitFor(() => {
      const snapshot = controller.inject().hooks.skillSettings.getSnapshot()
      expect(snapshot.failed).toBe(true)
      expect(snapshot.saving).toBe(false)
    })
  })

  it('clears stale overrides through the remote and reloads the inventory', async () => {
    const inventory = vi.fn<() => Promise<Result>>().mockResolvedValue({ ok: true, value: INVENTORY })
    const clearOrphanedEntries = vi.fn<() => Promise<ClearResult>>()
      .mockResolvedValue({ ok: true, value: { cleared: 2 } })
    const controller = new SkillsSettingsController(scope({}) as never, remote({ inventory, clearOrphanedEntries }))
    const state = () => controller.inject().hooks.skillSettings.getSnapshot()

    controller.inject().clearOrphans()
    await vi.waitFor(() => { expect(clearOrphanedEntries).toHaveBeenCalledTimes(1) })
    await vi.waitFor(() => {
      expect(state().clearing).toBe(false)
      expect(state().clearFailed).toBe(false)
    })
    // A successful cleanup reloads the inventory so the stale rows disappear.
    expect(inventory).toHaveBeenCalledTimes(1)
    expect(state().modes).toEqual({})
  })

  it('keeps only the latest load when responses arrive out of order', async () => {
    let resolveFirst: ((value: Result) => void) | undefined
    const first = new Promise<Result>((resolve) => { resolveFirst = resolve })
    const inventory = vi.fn<() => Promise<Result>>()
      .mockReturnValueOnce(first)
      .mockResolvedValue({ ok: true, value: INVENTORY })
    const controller = new SkillsSettingsController(scope({}) as never, remote({ inventory }))
    const state = () => controller.inject().hooks.skillSettings.getSnapshot()

    controller.inject().load()
    await vi.waitFor(() => { expect(inventory).toHaveBeenCalledTimes(1) })
    controller.inject().load()
    await vi.waitFor(() => { expect(inventory).toHaveBeenCalledTimes(2) })
    // The stale first response must not overwrite the fresher one.
    resolveFirst?.({ ok: true, value: { system: [], user: [], workspaces: [{ workspaceId: 'stale', path: '/stale', title: 'Stale', skills: [] }], orphaned: [] } })
    await vi.waitFor(() => { expect(state().inventory.status).toBe('ready') })
    await Promise.resolve()
    await Promise.resolve()
    expect(state().inventory).toEqual({ status: 'ready', value: INVENTORY })
  })

  it('marks a failed cleanup and ignores repeated requests while one is in flight', async () => {
    let release = (): void => {}
    const clearOrphanedEntries = vi.fn<() => Promise<ClearResult>>()
      .mockImplementation(() => new Promise<ClearResult>((resolve) => {
        release = () => { resolve({ ok: false, error: { code: 'remote', message: 'down' } }) }
      }))
    const controller = new SkillsSettingsController(scope({}) as never, remote({ clearOrphanedEntries }))
    const state = () => controller.inject().hooks.skillSettings.getSnapshot()

    controller.inject().clearOrphans()
    await vi.waitFor(() => { expect(state().clearing).toBe(true) })
    controller.inject().clearOrphans()
    expect(clearOrphanedEntries).toHaveBeenCalledTimes(1)

    release()
    await vi.waitFor(() => {
      expect(state().clearing).toBe(false)
      expect(state().clearFailed).toBe(true)
    })
  })
})
