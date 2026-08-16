import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

describe('web MCP OAuth persistence composition', () => {
  it('makes the settings-backed manager depend on the credential file provider lifecycle', () => {
    const patches = loadOverlayPatches('dsh web test', resolve(packageRoot, 'cordis.patch.yml'))
    const entries = patches.flatMap(patch => patch.insert ?? [])
    const manager = entries.find(entry => entry.id === 'mcp-client-settings')

    expect(manager?.name).toBe('@deepseek-ai/dsh-mcp-client')
    expect(manager?.inject).toEqual(['webServer', 'credentials'])
  })
})
