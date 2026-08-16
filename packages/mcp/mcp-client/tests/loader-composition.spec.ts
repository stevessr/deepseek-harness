/**
 * Real Loader proof for the Web MCP manager's credential lifecycle dependency.
 * A loading credential provider keeps the manager pending; only the ACTIVE
 * provider may be captured for OAuth state restoration.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import { CredentialProvider } from '@deepseek-ai/dsh-credentials'
import type { CredentialInfo, CredentialRef, ResolvedCredential } from '@deepseek-ai/dsh-credentials'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as McpClient from '@deepseek-ai/dsh-mcp-client'

let context: Context | undefined
let root: string | undefined
let credentialStarted: PromiseWithResolvers<void>
let releaseCredential: PromiseWithResolvers<void>
let managerStarted = false

class DelayedCredentialProvider extends CredentialProvider {
  protected async [Service.init](): Promise<void> {
    credentialStarted.resolve()
    await releaseCredential.promise
  }

  override resolve(_ref: CredentialRef): Promise<ResolvedCredential | undefined> {
    return Promise.resolve(undefined)
  }

  override describe(_ref: CredentialRef): Promise<CredentialInfo> {
    return Promise.resolve({ configured: false, writable: true })
  }

  override set(_ref: CredentialRef, _value: string): Promise<void> {
    return Promise.resolve()
  }

  override unset(_ref: CredentialRef): Promise<void> {
    return Promise.resolve()
  }
}

afterEach(async () => {
  releaseCredential?.resolve()
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

describe('mcp-client real Loader composition', () => {
  it('waits for the credential provider to become ACTIVE before starting the Web manager', async () => {
    credentialStarted = Promise.withResolvers()
    releaseCredential = Promise.withResolvers()
    managerStarted = false
    root = await mkdtemp(join(tmpdir(), 'dsh-mcp-loader-'))
    const configPath = join(root, 'cordis.yml')
    await writeFile(configPath, [
      '- id: credentials',
      '  name: test-delayed-credentials',
      '- id: mcp-client-settings',
      "  name: '@deepseek-ai/dsh-mcp-client'",
      '  inject: [webServer, credentials]',
      '  config:',
      '    servers: []',
      '',
    ].join('\n'))

    const ctx = new Context()
    context = ctx
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    ctx.provide('webServer', {
      host: '127.0.0.1',
      port: 4312,
      register: () => () => {},
    } as never)
    ctx.baseUrl = pathToFileURL(root).href + '/'
    await ctx.plugin(Loader)
    ctx.loader.builtins.include = Include
    const modules = new Map<string, unknown>([
      ['test-delayed-credentials', DelayedCredentialProvider],
      ['@deepseek-ai/dsh-mcp-client', {
        ...McpClient,
        apply: async (pluginContext: Context, config: McpClient.Config) => {
          managerStarted = true
          await McpClient.apply(pluginContext, config)
        },
      }],
    ])
    ctx.loader.internal = {
      version: 'v2',
      async import(specifier: string) {
        if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
        return modules.get(specifier)
      },
    } as unknown as NonNullable<typeof ctx.loader.internal>

    const loading = ctx.loader.create({
      name: 'cordis:include',
      config: { path: pathToFileURL(configPath).href },
    })
    await credentialStarted.promise
    await Promise.resolve()

    expect(ctx.get('credentials')).toBeUndefined()
    expect(managerStarted).toBe(false)

    releaseCredential.resolve()
    await loading
    await ctx.loader.await()

    expect(ctx.get('credentials')).toBeInstanceOf(DelayedCredentialProvider)
    expect(managerStarted).toBe(true)
  })
})
