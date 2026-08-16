// @vitest-environment jsdom
import { useSyncExternalStore } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SkillsSettingsController } from '../src/client/settings-controller.ts'
import { SkillsSettingsSection } from '../src/client/SkillsSettingsSection.tsx'
import type { SkillsSettingsSectionProps } from '../src/client/SkillsSettingsSection.tsx'
import { zh, type SkillsSettingsLocaleKey } from '../src/client/locales.ts'
import type { SkillManagerInventory } from '@deepseek-ai/dsh-api-remotes/client'

afterEach(cleanup)

type Result =
  | { readonly ok: true; readonly value: SkillManagerInventory }
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }

type ClearResult =
  | { readonly ok: true; readonly value: { readonly cleared: number } }
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }

const noopClearOrphanedEntries = vi.fn<() => Promise<ClearResult>>()
  .mockResolvedValue({ ok: true, value: { cleared: 0 } })

function scope(
  value: Record<string, 'default' | 'name' | 'original' | 'disabled' | 'hidden'> = {},
  options: { writable?: boolean; status?: 'loading' | 'ready' | 'unavailable' } = {},
) {
  let snapshot = {
    status: options.status ?? 'ready' as const,
    value: { entries: value },
    base: {},
    user: {},
    revision: 1,
    writable: options.writable ?? true,
    mode: 'host' as const,
  }
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    set: vi.fn(async (_field: string, next: unknown) => {
      snapshot = { ...snapshot, value: { entries: next as Record<string, never> }, revision: snapshot.revision + 1 }
      for (const listener of listeners) listener()
    }),
    unset: vi.fn(async () => {}),
  }
}

const t = ((key: SkillsSettingsLocaleKey): string => zh[key]) as SkillsSettingsSectionProps['t']

function props(controller: SkillsSettingsController): SkillsSettingsSectionProps {
  const face = controller.inject()
  const source = face.hooks.skillSettings
  const useSkillSettings = (selector: (value: unknown) => unknown): never =>
    useSyncExternalStore(
      listener => source.subscribe(listener),
      () => selector(source.getSnapshot()) as never,
      () => selector(source.getSnapshot()) as never,
    )
  return {
    t,
    useSkillSettings,
    load: face.load,
    setMode: face.setMode,
    clearOrphans: face.clearOrphans,
  } as unknown as SkillsSettingsSectionProps
}

const INVENTORY: SkillManagerInventory = {
  system: [
    {
      id: 'system-path', name: 'system-skill', description: 'System skill', path: '/system/skill.md',
      source: 'system-dsh', location: 'system', mode: 'original',
      invocation: { modelInvocable: true, userInvocable: true },
    },
  ],
  user: [
    {
      id: 'user-path', name: 'user-skill', description: 'User skill', path: '/user/skill.md',
      source: 'user-dsh', location: 'user', mode: 'original',
      invocation: { modelInvocable: false, userInvocable: true },
    },
  ],
  workspaces: [
    {
      workspaceId: 'ws-1', path: '/workspaces/first', title: 'First workspace',
      skills: [
        {
          id: 'workspace-path', name: 'workspace-skill', description: 'Workspace skill', path: '/workspaces/first/skill.md',
          source: 'project-dsh', location: 'workspace', mode: 'original', workspaceId: 'ws-1',
          workspacePath: '/workspaces/first', workspaceTitle: 'First workspace',
          invocation: { modelInvocable: true, userInvocable: false },
        },
      ],
    },
  ],
  orphaned: [],
}

const EMPTY: SkillManagerInventory = { system: [], user: [], workspaces: [], orphaned: [] }

describe('SkillsSettingsController', () => {
  it('loads the grouped inventory and writes mode changes through the settings scope', async () => {
    const inventory = vi.fn<() => Promise<Result>>()
      .mockResolvedValue({ ok: true, value: INVENTORY })
    const settings = scope({ 'user-path': 'hidden' })
    const controller = new SkillsSettingsController(settings, { inventory, clearOrphanedEntries: noopClearOrphanedEntries })
    const face = controller.inject()

    // The section mount drives the load; the controller itself stays idle.
    expect(face.hooks.skillSettings.getSnapshot().inventory).toEqual({ status: 'loading' })
    expect(inventory).not.toHaveBeenCalled()
    face.load()

    await waitFor(() => {
      expect(controller.inject().hooks.skillSettings.getSnapshot().inventory.status).toBe('ready')
    })
    expect(face.hooks.skillSettings.getSnapshot().modes).toEqual({ 'user-path': 'hidden' })

    face.setMode('system-path', 'name')
    await vi.waitFor(() => { expect(settings.set).toHaveBeenCalledWith('entries', { 'user-path': 'hidden', 'system-path': 'name' }) })

    face.setMode('user-path', 'original')
    await vi.waitFor(() => { expect(settings.set).toHaveBeenLastCalledWith('entries', { 'system-path': 'name' }) })
    expect(settings.getSnapshot().value.entries).toEqual({ 'system-path': 'name' })
  })
})

describe('SkillsSettingsSection', () => {
  it('renders independent system, user, and workspace groups and changes one skill mode', async () => {
    const settings = scope()
    const controller = new SkillsSettingsController(settings, {
      inventory: vi.fn<() => Promise<Result>>().mockResolvedValue({ ok: true, value: INVENTORY }),
      clearOrphanedEntries: noopClearOrphanedEntries,
    })
    const view = render(<SkillsSettingsSection {...props(controller)} />)
    await waitFor(() => { expect(controller.inject().hooks.skillSettings.getSnapshot().inventory.status).toBe('ready') })

    expect(screen.getByRole('heading', { name: '系统' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '用户' })).toBeTruthy()
    expect(screen.getByText('First workspace')).toBeTruthy()
    expect(screen.getByText('/workspaces/first')).toBeTruthy()

    const rows = view.container.querySelectorAll('[data-skill-entry]')
    expect(rows).toHaveLength(3)
    expect(rows[0]?.getAttribute('data-location')).toBe('system')
    expect(rows[1]?.getAttribute('data-location')).toBe('user')
    expect(rows[2]?.getAttribute('data-location')).toBe('workspace')
    expect(rows[2]?.getAttribute('data-mode')).toBe('original')

    const selects = screen.getAllByRole('combobox')
    await act(async () => { fireEvent.change(selects[0]!, { target: { value: 'name' } }) })
    await waitFor(() => { expect(settings.set).toHaveBeenCalledWith('entries', { 'system-path': 'name' }) })
    view.rerender(<SkillsSettingsSection {...props(controller)} />)
    expect(view.container.querySelector('[data-location="system"]')?.getAttribute('data-mode')).toBe('name')
  })

  it('refreshes the inventory from the ready state without remounting', async () => {
    const inventory = vi.fn<() => Promise<Result>>().mockResolvedValue({ ok: true, value: INVENTORY })
    const controller = new SkillsSettingsController(scope(), { inventory, clearOrphanedEntries: noopClearOrphanedEntries })
    const view = render(<SkillsSettingsSection {...props(controller)} />)
    await waitFor(() => { expect(inventory).toHaveBeenCalledTimes(1) })

    fireEvent.click(screen.getByRole('button', { name: zh.refresh }))
    await waitFor(() => { expect(inventory).toHaveBeenCalledTimes(2) })
    view.unmount()
  })

  it('renders stale overrides and cleans them up through the remote', async () => {
    const settings = scope()
    const inventory = vi.fn<() => Promise<Result>>()
      .mockResolvedValueOnce({ ok: true, value: { ...INVENTORY, orphaned: [{ id: 'stale-path', mode: 'hidden' }] } })
      .mockResolvedValue({ ok: true, value: INVENTORY })
    const clearOrphanedEntries = vi.fn<() => Promise<ClearResult>>()
      .mockResolvedValue({ ok: true, value: { cleared: 1 } })
    const controller = new SkillsSettingsController(settings, { inventory, clearOrphanedEntries })
    const view = render(<SkillsSettingsSection {...props(controller)} />)

    await waitFor(() => { expect(screen.getByRole('heading', { name: zh.orphanedGroup })).toBeTruthy() })
    const orphanRow = view.container.querySelector('[data-orphan-id="stale-path"]')!
    expect(orphanRow.textContent).toContain('stale-path')
    expect(orphanRow.textContent).toContain(zh.modeHidden)

    fireEvent.click(screen.getByRole('button', { name: zh.cleanOrphans }))
    await waitFor(() => { expect(clearOrphanedEntries).toHaveBeenCalledOnce() })
    await waitFor(() => { expect(screen.queryByRole('heading', { name: zh.orphanedGroup })).toBeNull() })
    expect(inventory).toHaveBeenCalledTimes(2)
    view.unmount()
  })

  it('reports a failed stale-override cleanup', async () => {
    const clearOrphanedEntries = vi.fn<() => Promise<ClearResult>>()
      .mockRejectedValue(new Error('offline'))
    const controller = new SkillsSettingsController(scope(), {
      inventory: vi.fn<() => Promise<Result>>()
        .mockResolvedValue({ ok: true, value: { ...INVENTORY, orphaned: [{ id: 'stale-path', mode: 'name' }] } }),
      clearOrphanedEntries,
    })
    const view = render(<SkillsSettingsSection {...props(controller)} />)
    await waitFor(() => { expect(screen.getByRole('heading', { name: zh.orphanedGroup })).toBeTruthy() })

    fireEvent.click(screen.getByRole('button', { name: zh.cleanOrphans }))
    await waitFor(() => { expect(screen.getByText(zh.cleanFailed)).toBeTruthy() })
    expect(screen.getByRole('heading', { name: zh.orphanedGroup })).toBeTruthy()
    view.unmount()
  })
})


describe('SkillsSettingsSection view states', () => {
  it('renders loading and error states and retries the inventory', async () => {
    const settings = scope()
    const inventory = vi.fn<() => Promise<Result>>()
      .mockResolvedValueOnce({ ok: false, error: { code: 'remote', message: 'down' } })
      .mockResolvedValue({ ok: true, value: EMPTY })
    const controller = new SkillsSettingsController(settings, { inventory, clearOrphanedEntries: noopClearOrphanedEntries })

    const view = render(<SkillsSettingsSection {...props(controller)} />)
    expect(screen.getByText(zh.loading)).toBeTruthy()
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toBe(zh.loadError) })

    fireEvent.click(screen.getByRole('button', { name: zh.retry }))
    await waitFor(() => { expect(screen.getByText(zh.empty)).toBeTruthy() })
    expect(inventory).toHaveBeenCalledTimes(2)
    expect(view.container.querySelectorAll('[data-skill-entry]')).toHaveLength(0)
  })

  it('renders unavailable, read-only, saving, and save-failed notices', async () => {
    const unavailable = new SkillsSettingsController(scope({}, { status: 'unavailable' }), {
      inventory: vi.fn<() => Promise<Result>>().mockResolvedValue({ ok: true, value: EMPTY }),
      clearOrphanedEntries: noopClearOrphanedEntries,
    })
    const unavailableView = render(<SkillsSettingsSection {...props(unavailable)} />)
    expect(screen.getByText(zh.unavailable)).toBeTruthy()
    unavailableView.unmount()

    const readOnlySettings = scope({}, { writable: false })
    const readOnly = new SkillsSettingsController(readOnlySettings, {
      inventory: vi.fn<() => Promise<Result>>().mockResolvedValue({ ok: true, value: INVENTORY }),
      clearOrphanedEntries: noopClearOrphanedEntries,
    })
    const readOnlyView = render(<SkillsSettingsSection {...props(readOnly)} />)
    await waitFor(() => { expect(readOnly.inject().hooks.skillSettings.getSnapshot().inventory.status).toBe('ready') })
    expect(screen.getByText(zh.readOnly)).toBeTruthy()
    expect(screen.getAllByRole('combobox')[0]?.hasAttribute('disabled')).toBe(true)
    readOnlyView.unmount()

    const savingSettings = scope({})
    let release = (): void => {}
    savingSettings.set.mockImplementation(() => new Promise<void>((resolve) => { release = resolve }))
    const saving = new SkillsSettingsController(savingSettings, {
      inventory: vi.fn<() => Promise<Result>>().mockResolvedValue({ ok: true, value: INVENTORY }),
      clearOrphanedEntries: noopClearOrphanedEntries,
    })
    const savingView = render(<SkillsSettingsSection {...props(saving)} />)
    await waitFor(() => { expect(saving.inject().hooks.skillSettings.getSnapshot().inventory.status).toBe('ready') })
    saving.inject().setMode('system-path', 'name')
    await vi.waitFor(() => { expect(saving.inject().hooks.skillSettings.getSnapshot().saving).toBe(true) })
    savingView.rerender(<SkillsSettingsSection {...props(saving)} />)
    expect(screen.getByText(zh.saving)).toBeTruthy()
    release()
    await vi.waitFor(() => { expect(saving.inject().hooks.skillSettings.getSnapshot().saving).toBe(false) })
    savingView.unmount()

    const failedSettings = scope({})
    failedSettings.set.mockRejectedValueOnce(new Error('conflict'))
    const failed = new SkillsSettingsController(failedSettings, {
      inventory: vi.fn<() => Promise<Result>>().mockResolvedValue({ ok: true, value: INVENTORY }),
      clearOrphanedEntries: noopClearOrphanedEntries,
    })
    const failedView = render(<SkillsSettingsSection {...props(failed)} />)
    await waitFor(() => { expect(failed.inject().hooks.skillSettings.getSnapshot().inventory.status).toBe('ready') })
    failed.inject().setMode('system-path', 'hidden')
    await vi.waitFor(() => { expect(failed.inject().hooks.skillSettings.getSnapshot().failed).toBe(true) })
    failedView.rerender(<SkillsSettingsSection {...props(failed)} />)
    expect(screen.getByText(zh.saveFailed)).toBeTruthy()
  })

  it('renders empty group and empty workspace states', async () => {
    const settings = scope()
    const controller = new SkillsSettingsController(settings, {
      inventory: vi.fn<() => Promise<Result>>().mockResolvedValue({
        ok: true,
        value: {
          system: [],
          user: [],
          workspaces: [{
            workspaceId: 'empty-ws', path: '/empty', title: 'Empty workspace', skills: [],
          }],
          orphaned: [],
        },
      }),
      clearOrphanedEntries: noopClearOrphanedEntries,
    })
    const view = render(<SkillsSettingsSection {...props(controller)} />)
    await waitFor(() => { expect(controller.inject().hooks.skillSettings.getSnapshot().inventory.status).toBe('ready') })
    expect(screen.getAllByText(zh.emptyGroup)).toHaveLength(3)
    expect(screen.queryByText(zh.empty)).toBeNull()
    view.unmount()
  })

  it('renders every management mode hint as the selected mode changes', async () => {
    const settings = scope()
    const controller = new SkillsSettingsController(settings, {
      inventory: vi.fn<() => Promise<Result>>().mockResolvedValue({ ok: true, value: INVENTORY }),
      clearOrphanedEntries: noopClearOrphanedEntries,
    })
    const view = render(<SkillsSettingsSection {...props(controller)} />)
    await waitFor(() => { expect(controller.inject().hooks.skillSettings.getSnapshot().inventory.status).toBe('ready') })
    const select = screen.getAllByRole('combobox')[0]!
    expect(screen.getAllByRole('option', { name: zh.modeDefault }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('option', { name: zh.modeName }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('option', { name: zh.modeOriginal }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('option', { name: zh.modeDisabled }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('option', { name: zh.modeHidden }).length).toBeGreaterThan(0)

    for (const mode of ['default', 'name', 'disabled', 'hidden', 'original'] as const) {
      fireEvent.change(select, { target: { value: mode } })
      await waitFor(() => {
        const snapshot = controller.inject().hooks.skillSettings.getSnapshot()
        expect(snapshot.saving).toBe(false)
      })
      view.rerender(<SkillsSettingsSection {...props(controller)} />)
      expect(screen.getAllByText(zh[mode === 'default' ? 'modeDefaultHint'
        : mode === 'name' ? 'modeNameHint'
          : mode === 'original' ? 'modeOriginalHint'
            : mode === 'disabled' ? 'modeDisabledHint'
              : 'modeHiddenHint']).length).toBeGreaterThan(0)
    }
    view.unmount()
  })
})
