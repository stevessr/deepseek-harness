import { describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Context } from '@deepseek-ai/cordis'
import SkillManagerService, { SKILL_MANAGER_SETTINGS_NS } from '../src/index.ts'
import type { SkillManagerMode } from '../src/types.ts'
import { SettingsConflictError } from '@deepseek-ai/dsh-settings'

async function tempDir(name: string): Promise<string> {
  return await mkdtemp(join(tmpdir(), `dsh-skill-manager-${name}-`))
}

async function writeSkill(root: string, name: string, description: string, body = 'Use the skill.'): Promise<string> {
  const dir = join(root, name)
  await mkdir(dir, { recursive: true })
  const path = join(dir, 'SKILL.md')
  await writeFile(path, `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`)
  return path
}

function fakeSettings(entries: Record<string, SkillManagerMode> = {}) {
  let stored = { ...entries }
  let callback: ((next: { entries: Record<string, SkillManagerMode> }) => void) | undefined
  const describe = vi.fn(() => [{ ns: SKILL_MANAGER_SETTINGS_NS, revision: 3 }])
  const replace = vi.fn(async (_ns: unknown, section: { entries: Record<string, SkillManagerMode> }) => {
    stored = { ...section.entries }
    callback?.({ entries: stored })
  })
  const scope = {
    get: () => ({ entries: stored }),
    watch: vi.fn((next: typeof callback extends undefined ? never : NonNullable<typeof callback>) => {
      callback = next
      return () => { callback = undefined }
    }),
    publish(next: { entries: Record<string, SkillManagerMode> }): void {
      stored = { ...next.entries }
      callback?.(next)
    },
  }
  return { scope, describe, replace }
}

async function harness(
  config: ConstructorParameters<typeof SkillManagerService>[1] & {
    settings?: Record<string, SkillManagerMode>
    workspaces?: Array<{ id: string; path: string; title: string }>
  } = {},
) {
  const { settings = {}, workspaces = [], ...pluginConfig } = config
  const ctx = new Context()
  const { scope, describe, replace } = fakeSettings(settings)
  ctx.provide('settings', { register: () => scope, ...scope, describe, replace })
  ctx.provide('workspaceRegistry', { list: () => workspaces })
  await ctx.plugin(SkillManagerService, pluginConfig)
  const manager = ctx.get('skillManager') as InstanceType<typeof SkillManagerService>
  return { ctx, manager, scope, describe, replace }
}

describe('dsh-skill-manager', () => {
  it('resolves every management mode from the settings entries', async () => {
    const root = await tempDir('resolve')
    const home = join(root, 'home')
    const skill = await writeSkill(home, 'one', 'First skill')
    const { manager, scope } = await harness({
      dshHome: home,
      agentsHome: join(root, 'agents'),
      settings: { [skill]: 'name' },
    })
    const subject = { name: 'one', source: 'user-dsh', provider: 'filesystem', path: skill }

    expect(manager.resolve(subject)).toEqual({
      mode: 'name',
      invocation: { modelInvocable: true, userInvocable: true },
      catalogDescription: false,
    })

    scope.publish({ entries: { [skill]: 'original' } })
    expect(manager.resolve(subject)).toBeUndefined()
    scope.publish({ entries: { [skill]: 'disabled' } })
    expect(manager.resolve(subject)?.invocation).toEqual({
      modelInvocable: false,
      userInvocable: true,
    })
    scope.publish({ entries: { [skill]: 'hidden' } })
    expect(manager.resolve(subject)?.invocation).toEqual({
      modelInvocable: false,
      userInvocable: false,
    })
    scope.publish({ entries: { [skill]: 'default' } })
    expect(manager.resolve(subject)?.catalogDescription).toBe(true)
  })

  it('groups system, user, and each workspace independently', async () => {
    const root = await tempDir('groups')
    const home = join(root, 'home')
    const agents = join(root, 'agents')
    const bundled = join(root, 'bundled')
    const custom = join(root, 'custom')
    const first = join(root, 'first')
    const second = join(root, 'second')

    const system = await writeSkill(join(home, 'skills', '.system'), 'system-skill', 'System skill')
    const bundledSkill = await writeSkill(bundled, 'bundled-skill', 'Bundled skill')
    const customSkill = await writeSkill(custom, 'custom-skill', 'Custom skill')
    const user = await writeSkill(join(home, 'skills'), 'user-skill', 'User skill')
    const agentsSkill = await writeSkill(join(agents, 'skills'), 'agents-skill', 'Agents skill')
    const firstWorkspace = await writeSkill(join(first, '.dsh', 'skills'), 'first-skill', 'First workspace skill')
    const secondWorkspace = await writeSkill(join(second, '.agents', 'skills'), 'second-skill', 'Second workspace skill')

    const { manager } = await harness({
      dshHome: home,
      agentsHome: agents,
      bundledSkillDir: bundled,
      customSkillDirs: [custom],
      workspaces: [
        { id: 'ws-1', path: first, title: 'First' },
        { id: 'ws-2', path: second, title: 'Second' },
      ],
    })

    const inventory = await manager.inventory()
    expect(inventory.system.map(entry => entry.name)).toEqual(['bundled-skill', 'custom-skill', 'system-skill'])
    expect(inventory.user.map(entry => entry.name)).toEqual(['agents-skill', 'user-skill'])
    expect(inventory.workspaces).toEqual([
      {
        workspaceId: 'ws-1',
        path: first,
        title: 'First',
        skills: [expect.objectContaining({ name: 'first-skill', id: firstWorkspace, location: 'workspace', mode: 'original' })],
      },
      {
        workspaceId: 'ws-2',
        path: second,
        title: 'Second',
        skills: [expect.objectContaining({ name: 'second-skill', id: secondWorkspace, location: 'workspace', mode: 'original' })],
      },
    ])

    expect(inventory.system.map(entry => entry.id)).toEqual([bundledSkill, customSkill, system])
    expect(inventory.user.map(entry => entry.id)).toEqual([agentsSkill, user])
  })

  it('reads persisted modes into inventory entries and applies settings watch', async () => {
    const root = await tempDir('watch')
    const home = join(root, 'home')
    const skill = await writeSkill(join(home, 'skills'), 'watched-skill', 'Watched skill')
    const { manager, scope } = await harness({
      dshHome: home,
      agentsHome: join(root, 'agents'),
      settings: { [skill]: 'hidden' },
    })

    expect((await manager.inventory()).user[0]?.mode).toBe('hidden')
    scope.publish({ entries: { [skill]: 'disabled' } })
    expect(manager.resolve({ name: 'watched-skill', source: 'user-dsh', provider: 'filesystem', path: skill })?.mode).toBe('disabled')
  })

  it('reports persisted overrides with no matching skill as orphaned', async () => {
    const root = await tempDir('orphaned')
    const home = join(root, 'home')
    const skill = await writeSkill(join(home, 'skills'), 'living', 'Living skill')
    const stale = join(home, 'skills', 'renamed', 'SKILL.md')
    const { manager } = await harness({
      dshHome: home,
      agentsHome: join(root, 'agents'),
      settings: { [skill]: 'hidden', [stale]: 'name' },
    })

    const inventory = await manager.inventory()
    expect(inventory.orphaned).toEqual([{ id: stale, mode: 'name' }])
    expect(inventory.user.map(entry => entry.name)).toEqual(['living'])
  })

  it('removes only orphaned overrides and reports the removed count', async () => {
    const root = await tempDir('clear')
    const home = join(root, 'home')
    const skill = await writeSkill(join(home, 'skills'), 'living', 'Living skill')
    const stale = join(home, 'skills', 'renamed', 'SKILL.md')
    const { manager, replace } = await harness({
      dshHome: home,
      agentsHome: join(root, 'agents'),
      settings: { [skill]: 'hidden', [stale]: 'name' },
    })

    const result = await manager.clearOrphanedEntries()
    expect(result).toEqual({ cleared: 1 })
    expect(replace).toHaveBeenCalledWith(
      SKILL_MANAGER_SETTINGS_NS,
      { entries: { [skill]: 'hidden' } },
      3,
    )
    expect((await manager.inventory()).orphaned).toEqual([])
  })

  it('recomputes once after a concurrent settings write', async () => {
    const root = await tempDir('conflict')
    const home = join(root, 'home')
    const skill = await writeSkill(join(home, 'skills'), 'living', 'Living skill')
    const stale = join(home, 'skills', 'renamed', 'SKILL.md')
    const { manager, replace } = await harness({
      dshHome: home,
      agentsHome: join(root, 'agents'),
      settings: { [skill]: 'hidden', [stale]: 'name' },
    })
    replace.mockRejectedValueOnce(new SettingsConflictError(SKILL_MANAGER_SETTINGS_NS, 1, 2))

    const result = await manager.clearOrphanedEntries()
    expect(result).toEqual({ cleared: 1 })
    expect(replace).toHaveBeenCalledTimes(2)
    expect((await manager.inventory()).orphaned).toEqual([])
  })

  it('leaves the settings document untouched when nothing is orphaned', async () => {
    const root = await tempDir('noop')
    const home = join(root, 'home')
    const skill = await writeSkill(join(home, 'skills'), 'living', 'Living skill')
    const { manager, replace } = await harness({
      dshHome: home,
      agentsHome: join(root, 'agents'),
      settings: { [skill]: 'default' },
    })

    expect(await manager.clearOrphanedEntries()).toEqual({ cleared: 0 })
    expect(replace).not.toHaveBeenCalled()
  })
})
