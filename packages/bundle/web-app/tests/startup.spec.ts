/**
 * The Web command-line provider over a real Loader tree: its ordinary service
 * releases a consumer whose config reads `ctx.webStartup` directly.
 */

import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import { internals, provideCmdline } from '@deepseek-ai/dsh-cmdline'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply, WEB_STARTUP_SERVICE, type StartupConfig, type WebStartupValues } from '../src/startup.ts'

/** What one fixture boot observed. */
interface Observed {
  exits: number[]
  out: string
  readerConfig?: unknown
}

const disposers: (() => Promise<void>)[] = []

afterEach(async () => {
  for (const dispose of disposers.splice(0)) await dispose()
  internals.stdout = process.stdout
  internals.stderr = process.stderr
})

/**
 * Mount the real provider and a consumer using injection-ordered config.
 * @param args - the invocation's inner arguments.
 * @returns the service value and observed consumer/process effects.
 */
async function bootProvider(args: string[], providerConfig?: StartupConfig): Promise<{
  values: WebStartupValues | undefined
  observed: Observed
}> {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-web-startup-'))
  const observed: Observed = { exits: [], out: '' }
  writeFileSync(join(dir, 'reader.mjs'), `
export function apply(_ctx, config) { globalThis.__webStartupObserved.readerConfig = config }
`)
  // Node imports the fixture row outside Vite's source resolver, so delegate
  // to the source-plane plugin already imported by this test.
  writeFileSync(join(dir, 'provider.mjs'), `
export const name = 'web-startup'
export const inject = ['cmdlineArgs']
export const apply = (ctx, config) => globalThis.__webStartupApply(ctx, config)`)
  writeFileSync(join(dir, 'cordis.yml'), [
    '- id: reader',
    `  name: ${pathToFileURL(join(dir, 'reader.mjs')).href}`,
    `  inject: [${WEB_STARTUP_SERVICE}]`,
    '  config:',
    "    host: !!js ctx.webStartup.host ?? '127.0.0.1'",
    '    openBrowser: !!js ctx.webStartup.openBrowser',
    '    port: !!js ctx.webStartup.port ?? 3080',
    '    trustedHosts: !!js ctx.webStartup.trustedHosts',
    '    cloudflareAccess: !!js ctx.webStartup.cloudflareAccess',
    '- id: provider',
    `  name: ${pathToFileURL(join(dir, 'provider.mjs')).href}`,
    providerConfig?.cloudflareAccess === undefined ? '' : '  config:',
    providerConfig?.cloudflareAccess === undefined ? '' : `    cloudflareAccess: ${JSON.stringify(providerConfig.cloudflareAccess)}`,
    '',
  ].join('\n'))
  const observing = { write: (chunk: string) => { observed.out += chunk; return true } }
  internals.stdout = observing
  internals.stderr = observing
  const globals = globalThis as unknown as {
    __webStartupApply: typeof apply
    __webStartupObserved: Observed
  }
  globals.__webStartupApply = apply
  globals.__webStartupObserved = observed

  const ctx = new Context()
  await ctx.plugin(Loader)
  ctx.loader.builtins.include = Include
  provideCmdline(ctx, { args, exit: code => void observed.exits.push(code) })
  await ctx.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(join(dir, 'cordis.yml')).href } })
  await ctx.loader.await()
  disposers.push(async () => { await ctx.fiber.dispose() })
  return {
    values: ctx.get(WEB_STARTUP_SERVICE) as WebStartupValues | undefined,
    observed,
  }
}

describe('web command-line provider', () => {
  it('publishes each flag and releases direct service expressions', async () => {
    const { values, observed } = await bootProvider([
      '--host', '127.0.0.1',
      '--no-open',
      '--port', '8080',
      '--trusted-host', 'lab.internal', 'lab-2.internal',
      '--trusted-host', '10.0.0.9',
      '--cloudflare-access-team', 'example.cloudflareaccess.com',
      '--cloudflare-access-audience', 'access-app-audience',
    ])
    expect(values).toEqual({
      host: '127.0.0.1',
      openBrowser: false,
      port: 8080,
      trustedHosts: ['lab.internal', 'lab-2.internal', '10.0.0.9'],
      cloudflareAccess: {
        teamDomain: 'example.cloudflareaccess.com',
        audience: 'access-app-audience',
      },
    })
    expect(observed.readerConfig).toEqual(values)
    expect(observed.exits).toEqual([])
  })

  it('leaves deployment values to each consumer when flags omit them', async () => {
    const { values, observed } = await bootProvider([])
    expect(values).toEqual({ openBrowser: true, trustedHosts: [] })
    expect(observed.readerConfig).toEqual({
      host: '127.0.0.1',
      openBrowser: true,
      port: 3080,
      trustedHosts: [],
      cloudflareAccess: undefined,
    })
  })

  it('falls back to a composed cloudflareAccess config when flags and env omit it', async () => {
    const { values, observed } = await bootProvider([], {
      cloudflareAccess: { teamDomain: 'config-team.cloudflareaccess.com', audience: 'config-audience' },
    })
    expect(values).toEqual({
      openBrowser: true,
      trustedHosts: [],
      cloudflareAccess: { teamDomain: 'config-team.cloudflareaccess.com', audience: 'config-audience' },
    })
    expect(observed.readerConfig).toEqual({
      host: '127.0.0.1',
      openBrowser: true,
      port: 3080,
      trustedHosts: [],
      cloudflareAccess: { teamDomain: 'config-team.cloudflareaccess.com', audience: 'config-audience' },
    })
    expect(observed.exits).toEqual([])
  })

  it('prints its own help and leaves the consumer pending', async () => {
    const { values, observed } = await bootProvider(['--help'])
    expect(observed.out).toContain('dsh --profile web')
    expect(observed.out).toContain('--no-open')
    expect(observed.out).toContain('--trusted-host')
    expect(observed.out).toContain('--cloudflare-access-team')
    expect(values).toBeUndefined()
    expect(observed.readerConfig).toBeUndefined()
    expect(observed.exits).toEqual([0])
  })

  it.each([
    ['--cloudflare-access-team', 'example.cloudflareaccess.com'],
    ['--cloudflare-access-audience', 'access-app-audience'],
  ])('rejects incomplete Cloudflare Access configuration (%s)', async (...args) => {
    const { values, observed } = await bootProvider(args)
    expect(observed.out).toContain('must be provided together')
    expect(values).toBeUndefined()
    expect(observed.readerConfig).toBeUndefined()
    expect(observed.exits).toEqual([1])
  })

  // Environment fallback: `DSH_CLOUDFLARE_ACCESS_TEAM` and
  // `DSH_CLOUDFLARE_ACCESS_AUDIENCE` name the same application so a tunnel
  // deployment can be started from a systemd unit or shell rc without spelling
  // the flags. A flag beats the matching env value (history and --help stay
  // legitimate); any partial or mixed-source configuration is a typo and is
  // refused before the service publishes.
  it('adopts the DSH_CLOUDFLARE_ACCESS_* env pair when the flags are absent', async () => {
    vi.stubEnv('DSH_CLOUDFLARE_ACCESS_TEAM', 'env-team.cloudflareaccess.com')
    vi.stubEnv('DSH_CLOUDFLARE_ACCESS_AUDIENCE', 'env-audience')
    try {
      const { values, observed } = await bootProvider([])
      expect(values).toEqual({
        openBrowser: true,
        trustedHosts: [],
        cloudflareAccess: { teamDomain: 'env-team.cloudflareaccess.com', audience: 'env-audience' },
      })
      expect(observed.readerConfig).toEqual({
        host: '127.0.0.1',
        openBrowser: true,
        port: 3080,
        trustedHosts: [],
        cloudflareAccess: { teamDomain: 'env-team.cloudflareaccess.com', audience: 'env-audience' },
      })
      expect(observed.exits).toEqual([])
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('lets the --cloudflare-access-* flags beat the env pair', async () => {
    vi.stubEnv('DSH_CLOUDFLARE_ACCESS_TEAM', 'env-team.cloudflareaccess.com')
    vi.stubEnv('DSH_CLOUDFLARE_ACCESS_AUDIENCE', 'env-audience')
    try {
      const { values, observed } = await bootProvider([
        '--cloudflare-access-team', 'flag-team.cloudflareaccess.com',
        '--cloudflare-access-audience', 'flag-audience',
      ])
      expect(values).toEqual({
        openBrowser: true,
        trustedHosts: [],
        cloudflareAccess: { teamDomain: 'flag-team.cloudflareaccess.com', audience: 'flag-audience' },
      })
      expect(observed.exits).toEqual([])
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it.each([
    ['DSH_CLOUDFLARE_ACCESS_TEAM', 'env-team.cloudflareaccess.com'],
    ['DSH_CLOUDFLARE_ACCESS_AUDIENCE', 'env-audience'],
  ])('rejects an incomplete DSH_CLOUDFLARE_ACCESS_* env pair (%s)', async (name, value) => {
    vi.stubEnv(name, value)
    try {
      const { values, observed } = await bootProvider([])
      expect(observed.out).toContain('must be set together')
      expect(values).toBeUndefined()
      expect(observed.readerConfig).toBeUndefined()
      expect(observed.exits).toEqual([1])
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('rejects a flag-supplied team paired with an env-only audience', async () => {
    vi.stubEnv('DSH_CLOUDFLARE_ACCESS_AUDIENCE', 'env-audience')
    try {
      const { values, observed } = await bootProvider(['--cloudflare-access-team', 'flag-team.cloudflareaccess.com'])
      expect(observed.out).toContain('must be provided together')
      expect(values).toBeUndefined()
      expect(observed.readerConfig).toBeUndefined()
      expect(observed.exits).toEqual([1])
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('rejects a non-numeric port before the consumer activates', async () => {
    const { values, observed } = await bootProvider(['--port', 'abc'])
    expect(observed.out).toContain('--port must be a number')
    expect(values).toBeUndefined()
    expect(observed.readerConfig).toBeUndefined()
    expect(observed.exits).toEqual([1])
  })

  it('publishes the all-interfaces host for LAN serving', async () => {
    const { values, observed } = await bootProvider(['--host', '0.0.0.0'])
    expect(values).toEqual({ host: '0.0.0.0', openBrowser: true, trustedHosts: [] })
    expect(observed.readerConfig).toEqual({
      host: '0.0.0.0',
      openBrowser: true,
      port: 3080,
      trustedHosts: [],
      cloudflareAccess: undefined,
    })
    expect(observed.exits).toEqual([])
  })
})
