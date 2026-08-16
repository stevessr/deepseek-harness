import { describe, expect, it } from 'vitest'
import { isRemoteWorkspacePath, realpathNormalize } from '../src/paths.ts'

describe('workspace path normalization', () => {
  it('keeps SSH workspace identities out of local realpath probes', async () => {
    expect(isRemoteWorkspacePath('ssh://example.com/repo')).toBe(true)
    expect(await realpathNormalize('ssh://example.com/project/../repo')).toBe('ssh://example.com/repo')
  })

  it('keeps ordinary local paths on realpath normalization', async () => {
    expect(isRemoteWorkspacePath('/tmp/repo')).toBe(false)
  })
})
