/**
 * MCP client bridge plugin: connects to an external MCP server and registers
 * its tools on `ctx.tools` under server-qualified public names
 * (`mcp__<serverName>__<rawName>`). A static plugin instance connects to one
 * MCP server; a manager instance with `servers` reads the `mcp` settings
 * namespace and reconciles all user-managed servers.
 *
 * Namespace plugin (named exports, no default export). Lifecycle is
 * effect-scoped: disposal disconnects from the server, unregisters all tools,
 * and releases the `serverName` namespace reservation. HMR hot-swaps by
 * disposing the old instance and creating a new one; identical `serverName`
 * reproduces identical public tool names.
 *
 * @module @deepseek-ai/dsh-mcp-client
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { credentialRef, type CredentialProvider } from '@deepseek-ai/dsh-credentials'
import { settingsNamespace } from '@deepseek-ai/dsh-settings'
import { MAX_TIMER_DELAY_MS } from '@deepseek-ai/dsh-timeout'
import { RECONNECT_DEFAULTS, resolveReconnectPolicy, startConnection } from './connection.ts'
import type { ConnectionDependencies, ConnectionHandle, ReconnectConfig } from './connection.ts'
// Side-effect type import: declaration-merges `ctx.tools` onto Context.
import type {} from '@deepseek-ai/dsh-tools'
import { createMcpOAuthStateStore } from './oauth.ts'

export type {
  McpManagedTool, McpOAuthControl, McpOAuthEntry, McpOAuthPersistedState, McpOAuthRegistry, McpOAuthServerControl,
  McpOAuthStateStore, McpOAuthStatus,
} from './oauth.ts'
export { automaticMcpOAuthConfig, MCP_OAUTH_CALLBACK_PATH, McpOAuthProvider } from './oauth.ts'
export type { ConnectionDependencies, ConnectionHandle, ConnectionOutcome } from './connection.ts'
export { resolveReconnectPolicy, startConnection } from './connection.ts'
export type { ReconnectConfig, ResolvedReconnectPolicy } from './connection.ts'
/** Cordis plugin name used by loader diagnostics. */
export const name = 'mcp-client'

/** Services required by this plugin. */
export const inject = ['tools']

/** Default timeout for individual MCP tool calls (ms). */
const DEFAULT_TOOL_CALL_TIMEOUT_MS = 60_000

/** Valid `serverName`, kept below the public tool-name budget. */
const SERVER_NAME_PATTERN = /^[A-Za-z0-9_-]{1,32}$/

/**
 * Live `serverName` reservations per app, keyed off `ctx.root` (multiple apps
 * in one process — tests — must not see each other's names). A duplicate
 * namespace is a configuration error surfaced at plugin load, never silent
 * shadowing.
 */
const activeServerNames = new WeakMap<Context, Set<string>>()

function reserveServerName(ctx: Context, serverName: string): () => void {
  let names = activeServerNames.get(ctx.root)
  if (names === undefined) {
    names = new Set()
    activeServerNames.set(ctx.root, names)
  }
  if (names.has(serverName)) {
    throw new Error(
      `mcp-client: serverName "${serverName}" is already in use by another mcp-client instance — pick a unique serverName in settings or cordis.yml`,
    )
  }
  names.add(serverName)
  return () => { names.delete(serverName) }
}

// ---- Config ----

/** Config for connecting to an MCP server via a spawned child process over stdio. */
export interface StdioConfig {
  /** Selects child-process stdio transport. */
  transport: 'stdio'
  /**
   * Stable local namespace for this server's model-facing tool names
   * (`mcp__<serverName>__<rawName>`). Must match `[A-Za-z0-9_-]{1,32}` and be
   * unique across live mcp-client instances.
   */
  serverName: string
  /** Executable used to start the server. */
  command: string
  /** Arguments passed directly, without shell interpolation. */
  args: string[]
  /** Extra env vars merged on top of scrubbed ambient env. */
  env: Record<string, string>
  /** Working directory for the child process. */
  cwd: string
  /** Per-tool-call timeout in milliseconds. */
  toolCallTimeoutMs: number
  /** Fail plugin activation when the initial connection or tool synchronization fails. */
  failOnStartupError: boolean
  /** Automatic reconnect policy after a lost connection; omission uses the defaults. */
  reconnect?: ReconnectConfig
}

/** Configuration for optional OAuth 2.0 authorization on one HTTP server. */
export interface OAuthConfig {
  /** Browser redirect URI registered with the authorization server. */
  redirectUrl: string
  /** Dynamic-registration display name. */
  clientName?: string
  /** Pre-registered public client id; omission uses dynamic registration. */
  clientId?: string
  /** Credential reference for a pre-registered client secret; requires {@link clientId}. */
  clientSecretEnv?: string
  /** OAuth scopes requested during authorization. */
  scopes?: string[]
}

/** Config for connecting to an MCP server over Streamable HTTP (SSE). */
export interface StreamableHttpConfig {
  /** Selects Streamable HTTP transport. */
  transport: 'streamable-http'
  /** Stable local namespace for this server's model-facing tool names. */
  serverName: string
  /** MCP endpoint URL. */
  url: string
  /** Additional static headers attached to MCP requests. */
  headers: Record<string, string>
  /** Optional OAuth 2.0 flow; token state uses the credentials service when composed. */
  oauth?: OAuthConfig
  /** Per-tool-call timeout in milliseconds. */
  toolCallTimeoutMs: number
  /** Fail plugin activation when the initial connection or tool synchronization fails. */
  failOnStartupError: boolean
  /** Automatic reconnect policy after a lost connection; omission uses the defaults. */
  reconnect?: ReconnectConfig
}

/** One server entry stored by the WebUI's custom MCP settings page. */
export type McpServerConfig = StdioConfig | StreamableHttpConfig

/** Streamable HTTP server settings without static OAuth client metadata. */
export interface ManagedStreamableHttpConfig extends Omit<StreamableHttpConfig, 'oauth'> {
  /** Explicitly reject the static-only OAuth block in settings-backed entries. */
  oauth?: never
}

/** One server entry accepted from the WebUI's settings-backed manager. */
export type ManagedMcpServerConfig = StdioConfig | ManagedStreamableHttpConfig

/** Settings namespace written by the custom MCP page. */
export interface McpSettings {
  /** User-managed MCP server entries. */
  servers: ManagedMcpServerConfig[]
}

/** Settings namespace used by the WebUI custom MCP page. */
export const MCP_SETTINGS_NAMESPACE = settingsNamespace('mcp')

/** A manager-mode plugin config whose servers are sourced from settings. */
export interface ManagerConfig {
  /** Composition-provided server entries, overridden by the user settings layer. */
  servers: ManagedMcpServerConfig[]
}

/** A static one-server config or a settings-backed manager config. */
export type Config = McpServerConfig | ManagerConfig

const Reconnect: z<ReconnectConfig> = z.object({
  enabled: z.boolean().default(RECONNECT_DEFAULTS.enabled),
  initialDelayMs: z.number().min(1).max(MAX_TIMER_DELAY_MS).default(RECONNECT_DEFAULTS.initialDelayMs),
  maxDelayMs: z.number().min(1).max(MAX_TIMER_DELAY_MS).default(RECONNECT_DEFAULTS.maxDelayMs),
  maxAttempts: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(RECONNECT_DEFAULTS.maxAttempts),
})

const OAuth: z<OAuthConfig> = z.object({
  redirectUrl: z.string().required(),
  clientName: z.string(),
  clientId: z.string(),
  clientSecretEnv: z.string().pattern(/^[A-Za-z_][A-Za-z0-9_]*$/),
  scopes: z.array(String).default([]),
})

const Stdio: z<StdioConfig> = z.object({
  transport: z.const('stdio'),
  serverName: z.string().required().pattern(SERVER_NAME_PATTERN),
  command: z.string().required(),
  args: z.array(String).default([]),
  env: z.dict(String).default({}),
  cwd: z.string().default(''),
  toolCallTimeoutMs: z.number().default(DEFAULT_TOOL_CALL_TIMEOUT_MS),
  failOnStartupError: z.boolean().default(false),
  reconnect: Reconnect,
})

const StreamableHttp: z<StreamableHttpConfig> = z.object({
  transport: z.const('streamable-http'),
  serverName: z.string().required().pattern(SERVER_NAME_PATTERN),
  url: z.string().required(),
  headers: z.dict(String).default({}),
  // Schemastery object schemas carry `{}` as their implicit default, so an
  // unqualified nested object would make OAuth mandatory. `never()` is the
  // nullable branch that preserves an omitted optional object without
  // accepting a second sentinel value in the stored settings.
  oauth: z.union([OAuth, z.never()]),
  toolCallTimeoutMs: z.number().default(DEFAULT_TOOL_CALL_TIMEOUT_MS),
  failOnStartupError: z.boolean().default(false),
  reconnect: Reconnect,
})

/** Settings-backed HTTP configuration intentionally rejects OAuth client overrides. */
const ManagedStreamableHttp: z<ManagedStreamableHttpConfig> = z.object({
  transport: z.const('streamable-http'),
  serverName: z.string().required().pattern(SERVER_NAME_PATTERN),
  url: z.string().required(),
  headers: z.dict(String).default({}),
  oauth: z.never(),
  toolCallTimeoutMs: z.number().default(DEFAULT_TOOL_CALL_TIMEOUT_MS),
  failOnStartupError: z.boolean().default(false),
  reconnect: Reconnect,
})

/** Schema for one MCP server entry. */
export const McpServerConfigSchema: z<McpServerConfig> = z.union([Stdio, StreamableHttp])

/** Schema for one settings-backed MCP server entry. */
export const ManagedMcpServerConfigSchema: z<ManagedMcpServerConfig> = z.union([Stdio, ManagedStreamableHttp])

/** Schema for the settings-backed server collection. */
export const McpSettingsSchema: z<McpSettings> = z.object({
  servers: z.array(ManagedMcpServerConfigSchema).default([]),
})

/** Plugin config schema: one static server or a settings-backed collection. */
export const Config = z.union([
  Stdio,
  StreamableHttp,
  z.object({ servers: z.array(ManagedMcpServerConfigSchema).required() }),
]) as unknown as z<Config>

function assertHttpUrl(value: string, path: string): void {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error(`${path} must be an absolute HTTP(S) URL`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${path} must be an absolute HTTP(S) URL`)
  }
}

function isManagerConfig(config: Config): config is ManagerConfig {
  return 'servers' in config
}

function validateServerConfig(config: McpServerConfig, path = `mcp-client(${config.serverName})`): void {
  if (config.serverName.length === 0 || !SERVER_NAME_PATTERN.test(config.serverName)) {
    throw new Error(`${path}: serverName must match ${String(SERVER_NAME_PATTERN)}`)
  }
  if (!Number.isFinite(config.toolCallTimeoutMs) || config.toolCallTimeoutMs < 1 || config.toolCallTimeoutMs > MAX_TIMER_DELAY_MS) {
    throw new Error(`${path}: toolCallTimeoutMs must be a positive finite number no greater than ${MAX_TIMER_DELAY_MS}`)
  }
  resolveReconnectPolicy(config.reconnect, `${path}: reconnect`)
  if (config.transport === 'stdio') {
    if (config.command.trim() === '') throw new Error(`${path}: command must not be empty`)
    return
  }
  assertHttpUrl(config.url, `${path}: url`)
  if (config.oauth === undefined) return
  assertHttpUrl(config.oauth.redirectUrl, `${path}: oauth.redirectUrl`)
  if (config.oauth.clientSecretEnv !== undefined && config.oauth.clientId === undefined) {
    throw new Error(`${path}: oauth.clientSecretEnv requires oauth.clientId`)
  }
}

function validateSettings(value: McpSettings): void {
  const seen = new Set<string>()
  for (const [index, server] of value.servers.entries()) {
    validateServerConfig(server, `mcp.servers[${String(index)}]`)
    if (seen.has(server.serverName)) {
      throw new Error(`mcp.servers contains duplicate serverName "${server.serverName}"`)
    }
    seen.add(server.serverName)
  }
}

function validateConfig(config: Config): void {
  if (isManagerConfig(config)) {
    validateSettings({ servers: config.servers })
    return
  }
  validateServerConfig(config)
}

async function resolveOAuthClientSecret(
  credentials: CredentialProvider | undefined,
  config: StreamableHttpConfig,
): Promise<string | undefined> {
  const reference = config.oauth?.clientSecretEnv
  if (reference === undefined) return undefined
  if (credentials === undefined) {
    throw new Error(`mcp-client(${config.serverName}): oauth.clientSecretEnv requires the credentials service`)
  }
  const value = (await credentials.resolve(credentialRef(reference)))?.value
  if (value === undefined) {
    throw new Error(`mcp-client(${config.serverName}): OAuth client secret ${reference} is not configured`)
  }
  return value
}

async function resolveConnectionDependencies(ctx: Context, config: McpServerConfig): Promise<ConnectionDependencies> {
  if (config.transport !== 'streamable-http') return {}
  const credentials = ctx.get('credentials')
  const oauthClientSecret = await resolveOAuthClientSecret(credentials, config)
  const oauthStateStore = credentials === undefined
    ? undefined
    : createMcpOAuthStateStore(credentials, config.serverName, config.url, config.oauth?.clientId)
  return {
    ...oauthClientSecret === undefined ? {} : { oauthClientSecret },
    ...oauthStateStore === undefined ? {} : { oauthStateStore },
  }
}

async function startConfiguredConnection(ctx: Context, config: McpServerConfig): Promise<ConnectionHandle> {
  const reconnect = resolveReconnectPolicy(config.reconnect, `mcp-client(${config.serverName}): reconnect`)
  const dependencies = await resolveConnectionDependencies(ctx, config)
  return startConnection(ctx, config, reconnect, dependencies)
}

/** OAuth-capable HTTP connections keep activation responsive while authorization waits for the user. */
function defersInitialReadiness(config: McpServerConfig, connection: ConnectionHandle): boolean {
  return config.transport === 'streamable-http' && connection.oauth !== undefined
}

/** Settings-backed supervisor for all servers edited from the WebUI. */
class SettingsMcpManager {
  private readonly connections = new Map<string, ConnectionHandle>()
  private readonly configs = new Map<string, ManagedMcpServerConfig>()
  private readonly reservations = new Map<string, () => void>()
  private tail: Promise<void> = Promise.resolve()

  /** @param ctx - host context owning tools, credentials, and OAuth state. */
  constructor(private readonly ctx: Context) {}

  /**
   * Reconcile the live server set with a committed settings value.
   * @param servers - validated settings entries.
   * @returns settlement after removed or replaced connections are closed and
   * newly requested connections are started.
   */
  replace(servers: readonly ManagedMcpServerConfig[]): Promise<void> {
    this.tail = this.tail.then(async () => {
      const desired = new Map(servers.map(server => [server.serverName, server]))
      for (const [serverName, connection] of this.connections) {
        const next = desired.get(serverName)
        const previous = this.configs.get(serverName)
        if (next !== undefined && previous !== undefined && JSON.stringify(next) === JSON.stringify(previous)) continue
        await connection.dispose()
        this.connections.delete(serverName)
        this.configs.delete(serverName)
        this.reservations.get(serverName)?.()
        this.reservations.delete(serverName)
      }
      for (const server of servers) {
        if (this.connections.has(server.serverName)) continue
        let release: (() => void) | undefined
        let connection: ConnectionHandle | undefined
        try {
          release = reserveServerName(this.ctx, server.serverName)
          connection = await startConfiguredConnection(this.ctx, server)
          // Track a deferred OAuth connection before its first transport
          // attempt settles so a settings edit or plugin teardown can always
          // dispose it while authorization is pending.
          this.connections.set(server.serverName, connection)
          this.configs.set(server.serverName, server)
          this.reservations.set(server.serverName, release)
          if (defersInitialReadiness(server, connection)) continue
          const outcome = await connection.ready
          if (outcome.error !== undefined && server.failOnStartupError) {
            throw new Error(`mcp-client(${server.serverName}): initial connection or tool synchronization failed`, { cause: outcome.error })
          }
        } catch (error) {
          if (connection !== undefined) {
            this.connections.delete(server.serverName)
            this.configs.delete(server.serverName)
            this.reservations.delete(server.serverName)
            try { await connection.dispose() } catch { /* failed connection cleanup is best effort */ }
          }
          release?.()
          this.ctx.logger.error(`mcp-client(${server.serverName}): failed to start settings server: %s`, String(error))
        }
      }
    }).catch((error: unknown) => {
      this.ctx.logger.error('mcp-client: settings reconciliation failed: %s', String(error))
    })
    return this.tail
  }

  /** Close all settings-owned connections before the plugin unloads. */
  async dispose(): Promise<void> {
    await this.tail
    const connections = [...this.connections.values()]
    this.connections.clear()
    this.configs.clear()
    for (const release of this.reservations.values()) release()
    this.reservations.clear()
    await Promise.all(connections.map(connection => connection.dispose()))
  }
}

// ---- Plugin apply ----

/**
 * Mount a static MCP connection or settings-backed supervisor and publish its
 * initial tool generation before activation. This entry remains explicitly
 * `async`: Cordis treats a prototype-bearing
 * ordinary function as a constructor, whose returned Promise is not startup work.
 * @param ctx - plugin context carrying the tool registry.
 * @param config - resolved transport and server namespace configuration.
 * @returns startup readiness after connection and initial tool discovery settle.
 */
export async function apply(ctx: Context, config: Config): Promise<void> {
  if (isManagerConfig(config)) {
    validateConfig(config)
    const manager = new SettingsMcpManager(ctx)
    ctx.effect(() => async () => { await manager.dispose() }, 'mcp-client.settings-manager')
    // Start composition-provided entries immediately. The settings service may
    // activate after this plugin because it is not a hard dependency; the
    // deferred injection below then replaces this initial set with the user's
    // durable document when that service becomes available.
    await manager.replace(config.servers)
    ctx.inject(['settings'], (sctx) => {
      const scope = sctx.settings.register(MCP_SETTINGS_NAMESPACE, McpSettingsSchema, {
        base: { servers: config.servers },
        validate: validateSettings,
      })
      void manager.replace(scope.get().servers)
      sctx.effect(() => scope.watch((next) => { void manager.replace(next.servers) }), 'mcp-client.settings-watch')
    })
    return
  }
  // Fail loud at load: reconnect misconfiguration (including programmatic
  // construction that bypassed Schemastery) rejects THIS instance before any
  // effect registers.
  validateConfig(config)
  // Reserve the namespace before opening a transport: a duplicate
  // `serverName` fails THIS instance without leaking a started connection.
  const releaseServerName = reserveServerName(ctx, config.serverName)
  let connection: ConnectionHandle
  try {
    connection = await startConfiguredConnection(ctx, config)
  } catch (error) {
    releaseServerName()
    throw error
  }
  ctx.effect(() => releaseServerName, 'mcp-client.serverName')

  // The supervisor owns the client/transport generations, the reconnect
  // loop, and the live tool registrations; disposal stops reconnection,
  // quiesces in-flight work, and unregisters the current generation.
  ctx.effect(() => {
    return () => connection.dispose()
  }, 'mcp-client.connection')

  // OAuth-capable HTTP connections must leave the Host and WebUI available
  // while discovery or user authorization is pending. Other transports retain
  // the normal first-generation startup settlement semantics.
  if (defersInitialReadiness(config, connection)) return
  const outcome = await connection.ready
  if (outcome.error !== undefined && config.failOnStartupError) {
    throw new Error(`mcp-client(${config.serverName}): initial connection or tool synchronization failed`, { cause: outcome.error })
  }
}
