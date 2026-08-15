/**
 * Real-composition guard: the settings provider and the skill manager boot
 * from a test-only cordis.yml through the actual Loader + Include path, read
 * the `skills` namespace, and serve the grouped inventory from disk.
 */

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import FileSettingsProvider from '@deepseek-ai/dsh-settings-file'
import SkillManagerService, { SKILL_MANAGER_SETTINGS_NS } from '../src/index.ts'

let root: string | undefined
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

async function loadComposition(home: string, settingsPath: string): Promise<{ ctx: Context; manager: SkillManagerService }> {
  const configPath = join(root!, 'cordis.yml')
  await writeFile(configPath, [
    '- id: settings',
    "  name: '@deepseek-ai/dsh-settings-file'",
    '  config:',
    `    path: ${JSON.stringify(settingsPath)}`,
    '    debounceMs: 10',
    '- id: skill-manager',
    "  name: '@deepseek-ai/dsh-skill-manager'",
    '  config:',
    `    dshHome: ${JSON.stringify(home)}`,
    `    agentsHome: ${JSON.stringify(join(root!, 'agents'))}`,
    '',
  ].join('\n'))

  const ctx = new Context()
  context = ctx
  ctx.baseUrl = pathToFileURL(root!).href + '/'
  await ctx.plugin(Loader)
  ctx.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@deepseek-ai/dsh-settings-file', FileSettingsProvider],
    ['@deepseek-ai/dsh-skill-manager', SkillManagerService],
  ])
  ctx.loader.internal = {
    version: 'v2',
    async import(specifier: string) {
      if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
      return modules.get(specifier)
    },
  } as unknown as NonNullable<typeof ctx.loader.internal>
  await ctx.loader.create({
    name: 'cordis:include',
    config: { path: pathToFileURL(configPath).href },
  })
  await ctx.loader.await()
  return { ctx, manager: ctx.get('skillManager') as SkillManagerService }
}

describe('skill-manager real composition', () => {
  it('boots from cordis.yml, registers the skills namespace, and serves the system group', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-skill-manager-composition-'))
    const home = join(root, 'home')
    const settingsPath = join(root, 'settings.yaml')
    await writeFile(settingsPath, '')
    const skillPath = join(home, 'skills', '.system', 'system-skill', 'SKILL.md')
    await mkdir(join(skillPath, '..'), { recursive: true })
    await writeFile(skillPath, '---\nname: system-skill\ndescription: System skill\n---\n\nBody.\n')

    const { ctx, manager } = await loadComposition(home, settingsPath)

    expect(ctx.settings.describe().map(entry => entry.ns)).toEqual(['skills'])
    const inventory = await manager.inventory()
    expect(inventory.system).toMatchObject([
      { name: 'system-skill', location: 'system', mode: 'original', source: 'system-dsh' },
    ])
    expect(inventory.user).toEqual([])
    expect(inventory.workspaces).toHaveLength(1)
  })

  it('reports and clears an orphaned override through the real settings provider', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-skill-manager-orphans-'))
    const home = join(root, 'home')
    const settingsPath = join(root, 'settings.yaml')
    const stale = join(home, 'skills', 'renamed', 'SKILL.md')
    await writeFile(settingsPath, `skills:\n  entries:\n    ${JSON.stringify(stale)}: name\n`)
    const skillPath = join(home, 'skills', '.system', 'system-skill', 'SKILL.md')
    await mkdir(join(skillPath, '..'), { recursive: true })
    await writeFile(skillPath, '---\nname: system-skill\ndescription: System skill\n---\n\nBody.\n')

    const { ctx, manager } = await loadComposition(home, settingsPath)

    expect((await manager.inventory()).orphaned).toEqual([{ id: stale, mode: 'name' }])
    expect(await manager.clearOrphanedEntries()).toEqual({ cleared: 1 })
    const section = ctx.settings.get(SKILL_MANAGER_SETTINGS_NS) as { entries: Record<string, unknown> }
    expect(section.entries).toEqual({})
    expect((await manager.inventory()).orphaned).toEqual([])
  })
})
