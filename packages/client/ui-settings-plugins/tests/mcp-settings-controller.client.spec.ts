import { describe, expect, it } from 'vitest'
import { stubSettingsScope } from '@deepseek-ai/dsh-client-test-runtime'
import {
  McpSettingsController,
  newMcpServer,
  validateMcpServers,
  type McpSettingsDocument,
} from '../src/client/mcp-settings-controller.ts'

async function settle(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

describe('MCP settings controller', () => {
  it('builds transport-specific drafts and validates names, URLs, and ranges', () => {
    const stdio = newMcpServer('stdio', 0)
    const http = newMcpServer('streamable-http', 1)
    expect(stdio.command).toBe('')
    expect(stdio.args).toEqual([])
    expect(http.url).toBe('')
    expect(validateMcpServers([])).toBe(true)
    expect(validateMcpServers([stdio])).toBe(false)
    expect(validateMcpServers([{ ...stdio, command: 'node' }])).toBe(true)
    expect(validateMcpServers([{ ...http, url: 'file:///tmp/mcp' }])).toBe(false)
    expect(validateMcpServers([{ ...http, url: 'https://mcp.test', reconnect: { ...http.reconnect, maxAttempts: 1.5 } }])).toBe(false)
    expect(validateMcpServers([
      { ...stdio, serverName: 'same', command: 'node' },
      { ...http, serverName: 'same', url: 'https://mcp.test' },
    ])).toBe(false)
  })

  it('stages edits, removes optional transport fields, and saves one array field', async () => {
    const host = stubSettingsScope<McpSettingsDocument>()
    host.publish({
      status: 'ready',
      writable: true,
      value: { servers: [] },
      base: { servers: [] },
      user: {},
      revision: 1,
    })
    const face = new McpSettingsController(host.scope).inject()

    face.add('stdio')
    face.edit(0, { command: 'node', args: ['server.mjs'], env: { NODE_ENV: 'production' } })
    expect(face.hooks.mcpSettings.getSnapshot()).toMatchObject({ dirty: true, invalid: false })

    face.edit(0, {
      transport: 'streamable-http',
      url: 'https://mcp.test',
      headers: {},
      command: undefined,
      args: undefined,
      env: undefined,
      cwd: undefined,
    })
    const edited = face.hooks.mcpSettings.getSnapshot().servers[0]!
    expect(edited.transport).toBe('streamable-http')
    expect(edited.command).toBeUndefined()
    expect(edited.url).toBe('https://mcp.test')

    face.save()
    await settle()
    expect(host.set).toHaveBeenCalledWith('servers', [edited])
    expect(face.hooks.mcpSettings.getSnapshot()).toMatchObject({ dirty: false, saving: false })
  })

  it('keeps an invalid draft staged until the user corrects it', async () => {
    const host = stubSettingsScope<McpSettingsDocument>()
    host.publish({
      status: 'ready',
      writable: true,
      value: { servers: [] },
      base: { servers: [] },
      user: {},
    })
    const face = new McpSettingsController(host.scope).inject()
    face.add('streamable-http')
    face.edit(0, { url: 'not-a-url' })
    face.save()
    await settle()
    expect(host.set).not.toHaveBeenCalled()
    expect(face.hooks.mcpSettings.getSnapshot()).toMatchObject({ dirty: true, invalid: true })
  })
})
