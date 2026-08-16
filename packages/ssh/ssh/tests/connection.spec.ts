import { describe, expect, it } from 'vitest'
import { buildSshArgv, quotePosix, remoteWorkspacePath } from '../src/connection.ts'

describe('OpenSSH transport', () => {
  it('quotes POSIX values without invoking a local shell', () => {
    expect(quotePosix("a'b\\n")).toBe("'a'\\''b\\n'")
  })

  it('normalizes an SSH workspace URI for the configured destination', () => {
    expect(remoteWorkspacePath('ssh://example.com/project/../repo', { host: 'dev@example.com' })).toBe('/repo')
    expect(() => remoteWorkspacePath('ssh://other.example.com/repo', { host: 'dev@example.com' })).toThrow('does not match')
  })

  it('builds explicit host-key and authentication options', () => {
    expect(buildSshArgv({
      binary: 'ssh',
      host: 'dev@example.com',
      port: 2222,
      identityFile: '/keys/id_ed25519',
      knownHosts: '/keys/known_hosts',
      connectTimeoutSeconds: 7,
      strictHostKeyChecking: 'yes',
      remoteShell: '/bin/sh',
    }, ['/bin/sh', '-lc', 'printf ok'])).toEqual([
      '-p', '2222',
      '-i', '/keys/id_ed25519',
      '-o', 'UserKnownHostsFile=/keys/known_hosts',
      '-o', 'BatchMode=yes',
      '-o', 'ConnectTimeout=7',
      '-o', 'StrictHostKeyChecking=yes',
      'dev@example.com', '/bin/sh', '-lc', 'printf ok',
    ])
  })
})
