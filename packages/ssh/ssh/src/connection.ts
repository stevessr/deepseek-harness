/**
 * OpenSSH command-line transport used by the SSH providers.
 * @module @deepseek-ai/dsh-ssh/connection
 */

import { spawn } from 'node:child_process'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { Buffer } from 'node:buffer'
import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { scrubbedParentEnv } from '@deepseek-ai/dsh-subprocess'

declare module '@deepseek-ai/cordis' {
  interface Context {
    ssh: SshConnection
  }
}

/** SSH connection configuration. Authentication is delegated to OpenSSH. */
export interface Config {
  /** OpenSSH client executable. Defaults to "ssh". */
  binary?: string
  /** OpenSSH destination, for example "dev@example.com". */
  host: string
  /** TCP port. Omit to use the user's SSH configuration. */
  port?: number
  /** Identity file passed to OpenSSH. */
  identityFile?: string
  /** Known-hosts file. Omit to use OpenSSH's default. */
  knownHosts?: string
  /** Connection timeout in seconds. */
  connectTimeoutSeconds?: number
  /** Host-key policy. accept-new is useful for first-use managed hosts. */
  strictHostKeyChecking?: 'yes' | 'accept-new' | 'no'
  /** Remote shell used by providers. */
  remoteShell?: string
}

/** Fully resolved SSH configuration. */
export type ResolvedConfig = Required<Pick<Config, 'binary' | 'host' | 'connectTimeoutSeconds' | 'strictHostKeyChecking' | 'remoteShell'>>
  & Pick<Config, 'port' | 'identityFile' | 'knownHosts'>

/** Result of one non-zero-or-zero remote command. */
export interface SshExecResult {
  /** Remote command exit code, or null when the transport was signalled. */
  readonly exitCode: number | null
  /** Transport signal, or null for an exited command. */
  readonly signal: NodeJS.Signals | null
  /** Captured standard output. */
  readonly stdout: Buffer
  /** Captured standard error. */
  readonly stderr: Buffer
}

/** Options for a remote command. */
export interface SshExecOptions {
  /** Bytes written to the remote command's standard input. */
  readonly stdin?: Uint8Array
  /** Abort the local SSH process and therefore the remote command. */
  readonly signal?: AbortSignal | undefined
  /** Maximum bytes retained from stdout and stderr. */
  readonly maxOutputBytes?: number
}

/** A live OpenSSH child process with its stdin/stdout/stderr streams. */
export interface SshProcess {
  readonly child: ChildProcessWithoutNullStreams
  readonly done: Promise<SshExecResult>
}

/** Quote one value for the POSIX shell used by OpenSSH's remote command.
 * @param value - Value to quote.
 * @returns A single POSIX-shell word.
 */
export function quotePosix(value: string): string {
  return "'" + value.replaceAll("'", "'\\''") + "'"
}

/** Convert a session SSH URI into a remote POSIX path for this connection.
 * @param value - Session cwd or ordinary remote POSIX path.
 * @param config - Connection whose destination must own an SSH URI.
 * @returns The remote POSIX path.
 */
export function remoteWorkspacePath(value: string, config: Pick<ResolvedConfig, 'host' | 'port'>): string {
  if (!/^ssh:\/\//i.test(value)) return value
  const url = new URL(value)
  const configuredHost = config.host.slice(config.host.lastIndexOf('@') + 1).split(':')[0]
  if (url.hostname !== configuredHost) throw new Error(`ssh workspace URI host '${url.hostname}' does not match configured host '${configuredHost}'`)
  if (config.port !== undefined && url.port !== String(config.port)) {
    throw new Error(`ssh workspace URI port '${url.port || '22'}' does not match configured port '${config.port}'`)
  }
  return decodeURIComponent(url.pathname || '/')
}

/** Build the local OpenSSH argument vector without invoking a local shell.
 * @param config - Resolved connection options.
 * @param remoteArgv - Remote command arguments.
 * @returns Arguments for the local OpenSSH executable.
 */
export function buildSshArgv(config: ResolvedConfig, remoteArgv: readonly string[] = []): string[] {
  const args: string[] = []
  if (config.port !== undefined) args.push('-p', String(config.port))
  if (config.identityFile !== undefined) args.push('-i', config.identityFile)
  if (config.knownHosts !== undefined) args.push('-o', 'UserKnownHostsFile=' + config.knownHosts)
  args.push('-o', 'BatchMode=yes')
  args.push('-o', `ConnectTimeout=${config.connectTimeoutSeconds}`)
  args.push('-o', `StrictHostKeyChecking=${config.strictHostKeyChecking}`)
  args.push(config.host, ...remoteArgv)
  return args
}

/** Shared OpenSSH transport service. */
export class SshConnection extends Service {
  static Config: z<Config> = z.object({
    binary: z.string().default('ssh'),
    host: z.string().required(),
    port: z.number(),
    identityFile: z.string(),
    knownHosts: z.string(),
    connectTimeoutSeconds: z.number().default(10),
    strictHostKeyChecking: z.union(['yes', 'accept-new', 'no'] as const).default('yes'),
    remoteShell: z.string().default('/bin/sh'),
  })

  /** Validated connection settings used by every OpenSSH child. */
  readonly config: ResolvedConfig

  constructor(ctx: Context, config: Config) {
    super(ctx, 'ssh')
    const resolved = config as ResolvedConfig
    if (!Number.isSafeInteger(resolved.connectTimeoutSeconds) || resolved.connectTimeoutSeconds <= 0) {
      throw new Error('ssh: connectTimeoutSeconds must be a positive safe integer')
    }
    if (resolved.port !== undefined && (!Number.isSafeInteger(resolved.port) || resolved.port < 1 || resolved.port > 65535)) {
      throw new Error('ssh: port must be an integer between 1 and 65535')
    }
    if (resolved.host.trim() === '') throw new Error('ssh: host must be non-empty')
    this.config = resolved
  }

  /** Build an OpenSSH command for this connection.
   * @param remoteArgv - Remote command arguments.
   * @returns Arguments for the local OpenSSH executable.
   */
  argv(remoteArgv: readonly string[] = []): string[] {
    return buildSshArgv(this.config, remoteArgv)
  }

  /** Start one remote command without creating a local shell.
   * @param remoteCommand - Command interpreted by the remote POSIX shell.
   * @returns The live OpenSSH process and its completion promise.
   */
  spawn(remoteCommand: string): SshProcess {
    const child = spawn(this.config.binary, this.argv([this.config.remoteShell, '-lc', remoteCommand]), {
      stdio: 'pipe',
      env: scrubbedParentEnv(),
    })
    const stdout: Buffer[] = []
    const stderr: Buffer[] = []
    const append = (chunks: Buffer[], chunk: unknown): void => {
      if (typeof chunk === 'string' || chunk instanceof Uint8Array) chunks.push(Buffer.from(chunk))
    }
    child.stdout.on('data', (chunk) => { append(stdout, chunk) })
    child.stderr.on('data', (chunk) => { append(stderr, chunk) })
    const done = new Promise<SshExecResult>((resolve, reject) => {
      child.once('error', reject)
      child.once('close', (exitCode, signal) => {
        resolve({
          exitCode,
          signal,
          stdout: Buffer.concat(stdout),
          stderr: Buffer.concat(stderr),
        })
      })
    })
    return { child, done }
  }

  /** Execute one remote command and capture its result.
   * @param command - Command interpreted by the remote POSIX shell.
   * @param options - Input, cancellation, and output bounds.
   * @returns The remote exit facts and captured streams.
   */
  async exec(command: string, options: SshExecOptions = {}): Promise<SshExecResult> {
    if (options.maxOutputBytes !== undefined && (!Number.isSafeInteger(options.maxOutputBytes) || options.maxOutputBytes <= 0)) {
      throw new Error('ssh: maxOutputBytes must be a positive safe integer')
    }
    const processHandle = this.spawn(command)
    const onAbort = (): void => { processHandle.child.kill('SIGTERM') }
    if (options.signal?.aborted === true) onAbort()
    else options.signal?.addEventListener('abort', onAbort, { once: true })
    try {
      if (options.stdin !== undefined) processHandle.child.stdin.end(Buffer.from(options.stdin))
      else processHandle.child.stdin.end()
      const result = await processHandle.done
      const max = options.maxOutputBytes
      if (max !== undefined && (result.stdout.byteLength > max || result.stderr.byteLength > max)) {
        throw new Error(`ssh: command output exceeded the ${max}-byte limit`)
      }
      if (options.signal?.aborted === true) throw new Error('ssh: command aborted')
      return result
    } finally {
      options.signal?.removeEventListener('abort', onAbort)
    }
  }
}

export default SshConnection
