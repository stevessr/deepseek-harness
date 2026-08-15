import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import { stubSettingsScope } from '@deepseek-ai/dsh-client-test-runtime'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import { apply as applyLocale, inject as localeInject } from '@deepseek-ai/dsh-client-locale/client'
import * as TerminalClient from '../src/client/index.ts'
import { en, NS, zh } from '../src/client/locales.ts'

let root: string | undefined
let context: Context | undefined

/** Boot the UI plugin through the same Loader and YAML include path as the Web profile. */
async function boot(): Promise<Context> {
  root = await mkdtemp(join(tmpdir(), 'dsh-ui-terminal-loader-'))
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    '- id: slots',
    '  name: test:slot-registry',
    '- id: root',
    '  name: test:root-slot-owner',
    '- id: locale',
    '  name: test:locale',
    '- id: terminal',
    '  name: test:terminal-ui',
    '',
  ].join('\n'))

  context = new Context()
  context.baseUrl = pathToFileURL(root).href + '/'
  context.provide('connection', {
    api: { settings: {} },
    isLoopback: true,
    rpc: { call: async () => ({ ok: false, error: { code: 'internal', message: 'test', details: {} } }) },
  } as never)
  context.provide('remote', { $on: () => () => {} } as never)
  context.provide('settingsScope', { bind: () => stubSettingsScope().scope } as never)
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const rootOwner = {
    inject: ['slots'],
    apply(ctx: Context) {
      ctx.slots.register({
        name: 'root',
        children: {
          'sidebar.footer.action': { kind: 'list', scope: 'root' },
          'shell.overlay': { kind: 'list', scope: 'root' },
        },
      } as never, () => null)
    },
  }
  const modules = new Map<string, unknown>([
    ['test:slot-registry', { default: SlotRegistry }],
    ['test:root-slot-owner', rootOwner],
    ['test:locale', { inject: localeInject, apply: applyLocale }],
    ['test:terminal-ui', TerminalClient],
  ])
  context.loader.internal = {
    version: 'v2',
    async import(specifier: string) {
      if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
      return modules.get(specifier)
    },
  } as unknown as NonNullable<typeof context.loader.internal>
  await context.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(configPath).href } })
  await context.loader.await()
  return context
}

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

describe('ui-terminal real Loader composition', () => {
  it('loads both slot contributions and releases them with the Loader fiber', async () => {
    const ctx = await boot()
    const trigger = ctx.slots.entries('sidebar.footer.action').find(entry => entry.options.id === 'terminal')
    expect(trigger).toBeDefined()
    const injected = trigger?.inject?.({} as never)
    expect(injected).toBeDefined()
    expect(typeof injected?.openTerminal).toBe('function')
    expect(ctx.slots.entries('sidebar.footer.action').map(entry => entry.options.id)).toContain('terminal')
    expect(ctx.slots.entries('shell.overlay').map(entry => entry.options.id)).toContain('terminal')
    expect(ctx.locale.bind(NS)('title')).toBe(zh.title)
    ctx.locale.setLocale('en')
    expect(ctx.locale.bind(NS)('title')).toBe(en.title)
    const slots = ctx.slots
    const locale = ctx.locale
    await ctx.fiber.dispose()
    expect(slots.entries('sidebar.footer.action')).toEqual([])
    expect(slots.entries('shell.overlay')).toEqual([])
    expect(locale.bind(NS)('title')).not.toBe(en.title)
    context = undefined
  })
})
