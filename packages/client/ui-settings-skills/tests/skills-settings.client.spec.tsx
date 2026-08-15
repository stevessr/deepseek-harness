// @vitest-environment jsdom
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

function scope(value: Record<string, 'default' | 'name' | 'original' | 'disabled' | 'hidden'> = {}) {
  let snapshot = {
    status: 'ready' as const,
    value: { entries: value },
    base: {},
    user: {},
    revision: 1,
    writable: true,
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

function props(controller: SkillsSettingsController, state?: ReturnType<SkillsSettingsController['inject']>['hooks']['skillSettings']['getSnapshot']): SkillsSettingsSectionProps {
  const face = controller.inject()
  const snapshot = state ?? face.hooks.skillSettings.getSnapshot()
  return {
    t,
    useSkillSettings: (selector: (value: unknown) => unknown) => selector(snapshot) as never,
    load: face.load,
    setMode: face.setMode,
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
}

describe('SkillsSettingsController', () => {
  it('loads the grouped inventory and writes mode changes through the settings scope', async () => {
    const inventory = vi.fn<() => Promise<Result>>()
      .mockResolvedValue({ ok: true, value: INVENTORY })
    const settings = scope({ 'user-path': 'hidden' })
    const controller = new SkillsSettingsController(settings as never, { inventory })

    await waitFor(() => {
      expect(controller.inject().hooks.skillSettings.getSnapshot().inventory.status).toBe('ready')
    })
    const face = controller.inject()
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
    const controller = new SkillsSettingsController(settings as never, {
      inventory: vi.fn<() => Promise<Result>>().mockResolvedValue({ ok: true, value: INVENTORY }),
    })
    await waitFor(() => { expect(controller.inject().hooks.skillSettings.getSnapshot().inventory.status).toBe('ready') })

    const view = render(<SkillsSettingsSection {...props(controller)} />)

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
})
