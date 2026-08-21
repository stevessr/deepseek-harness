/**
 * The web app's command-line provider: it parses the `dsh --profile web` flag
 * family (`--host`, `--port`, `--trusted-host`, `--no-open`, and Cloudflare Access flags) and its `--help`
 * text, then provides the immutable values as {@link WEB_STARTUP_SERVICE}.
 * Ordinary rows inject that service before reading it from lazy config.
 * @module @deepseek-ai/dsh-web-app/startup
 */

import { Command } from 'commander'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { parseCmdline } from '@deepseek-ai/dsh-cmdline'

/** Stable Cordis plugin name. */
export const name = 'web-startup'

/** Services required before the flags can be resolved. */
export const inject = ['cmdlineArgs']

/** Service provided by this ordinary plugin and injected by flag-configured rows. */
export const WEB_STARTUP_SERVICE = 'webStartup'

/** What the web rows read from {@link WEB_STARTUP_SERVICE}. */
export interface WebStartupValues {
  /** Whether this invocation opens the default browser after startup. */
  openBrowser: boolean
  /** `--host`, absent when the invocation did not name one. */
  host?: string
  /** `--port`, absent when the invocation did not name one. */
  port?: number
  /** Explicit `--trusted-host` authorities, in argument order. */
  trustedHosts: string[]
  /** Cloudflare Access application allowed to authenticate remote management. */
  cloudflareAccess?: {
    /** Team hostname ending in `.cloudflareaccess.com`. */
    teamDomain: string
    /** Application Audience (AUD) tag. */
    audience: string
  }
}

/** Plugin config: durable fallbacks for the invocation-only web flags. */
export interface StartupConfig {
  /**
   * Cloudflare Access application identity used when neither the
   * `--cloudflare-access-*` flags nor the `DSH_CLOUDFLARE_ACCESS_*` env pair
   * names one. A tunnel deployment composes this once in a user-level
   * `cordis.yml` overlay instead of repeating the flags on every `dsh web`.
   */
  cloudflareAccess?: { teamDomain: string; audience: string } | undefined
}

export const Config: z<StartupConfig> = z.object({
  cloudflareAccess: z.union([
    z.object({
      teamDomain: String,
      audience: String,
    }),
    z.const(undefined),
  ]),
})

/** The web flag family, as commander parsed it. */
interface WebOptions {
  host?: string
  open: boolean
  port?: string
  trustedHost?: string[]
  cloudflareAccessTeam?: string
  cloudflareAccessAudience?: string
}

/**
 * Resolve the Cloudflare Access application identity from flags, falling back
 * to the `DSH_CLOUDFLARE_ACCESS_TEAM` / `DSH_CLOUDFLARE_ACCESS_AUDIENCE`
 * environment variables when the invocation named neither flag, and finally to
 * the plugin `config.cloudflareAccess` fallback. A tunnel deployment typically
 * composes the latter once in a user-level `cordis.yml` overlay so it does not
 * repeat the flags or env on every `dsh web`.
 *
 * Either both or neither of a pair must name the application, so a partial flag
 * pair or a partial env pair fails loudly as a typo rather than silently
 * authorizing the unstated half. A flag beats the matching env value, which
 * keeps `--help` and history legitimate; supplying one half by flag and the
 * other by env is a mixed-source contract, refused for the same reason a partial
 * flag pair is.
 * @param options - the commander-parsed Web flag family.
 * @param config - the durable plugin config fallback.
 * @param error - `program.error`, used to fail loudly on a partial pair.
 * @returns the resolved application identity, or undefined when no source set
 * both halves.
 * @throws via `error` on a partial or mixed-source configuration.
 */
function resolveCloudflareAccess(
  options: WebOptions,
  config: StartupConfig | undefined,
  error: (message: string) => never,
): { teamDomain: string; audience: string } | undefined {
  const teamFlag = options.cloudflareAccessTeam
  const audienceFlag = options.cloudflareAccessAudience
  const teamEnv = process.env.DSH_CLOUDFLARE_ACCESS_TEAM
  const audienceEnv = process.env.DSH_CLOUDFLARE_ACCESS_AUDIENCE
  if (teamFlag !== undefined && audienceFlag !== undefined) return { teamDomain: teamFlag, audience: audienceFlag }
  if (teamFlag !== undefined || audienceFlag !== undefined) {
    error('error: --cloudflare-access-team and --cloudflare-access-audience must be provided together')
  }
  if (teamEnv !== undefined && audienceEnv !== undefined) return { teamDomain: teamEnv, audience: audienceEnv }
  if (teamEnv !== undefined || audienceEnv !== undefined) {
    error('error: DSH_CLOUDFLARE_ACCESS_TEAM and DSH_CLOUDFLARE_ACCESS_AUDIENCE must be set together')
  }
  return config?.cloudflareAccess
}

/**
 * This app's command: its flags, its description, and its help text.
 * @returns a fresh program, so one process can parse more than once (tests).
 */
function webCommand(): Command {
  return new Command()
    .name('dsh --profile web')
    .description('Serve the DeepSeek Harness browser UI.')
    .helpOption('-h, --help', 'show this help')
    .option('--host <host>', 'bind host')
    .option('--no-open', 'do not open the Web UI in the default browser')
    .option('--port <port>', 'listen port; pass 0 to let the OS pick a free one')
    .option('--trusted-host <authority...>', 'extra authority the /api browser-trust fence accepts (host or host:port; repeatable)')
    .option('--cloudflare-access-team <domain>', 'Cloudflare Access team hostname for authenticated remote management')
    .option('--cloudflare-access-audience <audience>', 'Cloudflare Access application Audience (AUD) tag')
    .addHelpText('after', `
Examples:
  dsh --profile web                          serve on the composed host and port
  dsh --profile web --no-open                serve without opening a browser
  dsh --profile web --port 8080              serve on another port
`)
}

/**
 * Parse and provide the Web invocation as an ordinary Cordis service. The
 * command publishes the flags this invocation named; a non-numeric `--port`
 * is a usage error, so on rejection (and on `--help`) nothing is provided.
 * @param ctx - context carrying the command line.
 */
export function apply(ctx: Context, config?: StartupConfig): void {
  const program = webCommand()
  program.action(() => {
    const options = program.opts<WebOptions>()
    if (options.port !== undefined && !/^\d+$/.test(options.port)) {
      program.error(`error: --port must be a number, got ${JSON.stringify(options.port)}`)
    }
    const cloudflareAccess = resolveCloudflareAccess(options, config, program.error.bind(program) as (message: string) => never)
    ctx.provide(WEB_STARTUP_SERVICE, {
      openBrowser: options.open,
      ...options.host !== undefined && { host: options.host },
      ...options.port !== undefined && { port: Number(options.port) },
      trustedHosts: options.trustedHost ?? [],
      ...cloudflareAccess !== undefined && { cloudflareAccess },
    } satisfies WebStartupValues)
  })
  parseCmdline(ctx, program)
}
