import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import TerminalSessionService from '@deepseek-ai/dsh-terminal'
import * as TerminalWeb from '../src/index.ts'
import type { HostConnectionHandle } from '@deepseek-ai/dsh-client-connection'

let root: string | undefined
let context: Context | undefined

/** Boot the host bridge, Agent registry, and terminal service through Loader YAML. */
async function boot(): Promise<{ ctx: Context; isRegistered: () => boolean }> {
  root = await mkdtemp(join(tmpdir(), 'dsh-terminal-web-loader-'))
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    '- id: agents',
    '  name: test:agents',
    '- id: terminals',
    '  name: test:terminals',
    '- id: terminal-web',
    '  name: test:terminal-web',
    '',
  ].join('\n'))

  let registered = false
  const connection: HostConnectionHandle = {
    rpc: {
      handle(channel, _handler, options) {
        expect(channel).toBe('/terminal')
        expect(options.authority).toBe('loopback')
        registered = true
        return async () => { registered = false }
      },
      intercept: () => { throw new Error('unexpected interceptor') },
    },
  }
  context = new Context()
  context.baseUrl = pathToFileURL(root).href + '/'
  context.provide('connection', connection)
  context.provide('agentPresets', { serviceFor: () => context?.get('terminals') } as never)
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['test:agents', { default: AgentRegistry }],
    ['test:terminals', { default: TerminalSessionService }],
    ['test:terminal-web', TerminalWeb],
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
  return { ctx: context, isRegistered: () => registered }
}

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

describe('terminal-web real Loader composition', () => {
  it('registers and disposes the loopback RPC channel in the assembled host tree', async () => {
    const { ctx, isRegistered } = await boot()
    expect([...ctx.loader.entries()].map(entry => entry.options.id)).toContain('terminal-web')
    expect(isRegistered()).toBe(true)
    await ctx.fiber.dispose()
    expect(isRegistered()).toBe(false)
    context = undefined
  })
})
