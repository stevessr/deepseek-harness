/** OAuth 2.0 state and callback controls for one Streamable HTTP MCP server. */

import { createHash, randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import { credentialRef, type CredentialProvider } from '@deepseek-ai/dsh-credentials'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type { OAuthClientProvider, OAuthDiscoveryState } from '@modelcontextprotocol/sdk/client/auth.js'
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from '@modelcontextprotocol/sdk/shared/auth.js'
import { z } from 'zod'
import type { OAuthConfig } from './index.ts'

/** Route used by the process-local OAuth callback. */
export const MCP_OAUTH_CALLBACK_PATH = '/mcp/oauth/callback'

/**
 * Derive the loopback callback used by automatic OAuth discovery.
 *
 * The WebServer exposes the actual bound port, including when the deployment
 * requested an OS-assigned port. A wildcard bind is intentionally converted to
 * loopback: `0.0.0.0` is a listen address, not a browser destination. Users
 * operating the Web UI through a remote hostname can still provide an
 * explicit `oauth.redirectUrl` override.
 *
 * @param ctx - Context whose optional WebServer owns the callback route.
 * @param serverName - Local MCP namespace included in the callback query.
 * @returns An absolute loopback callback URL, or `undefined` without a WebServer.
 */
export function automaticMcpOAuthConfig(ctx: Context, serverName: string): OAuthConfig | undefined {
  const webServer = ctx.get('webServer')
  if (webServer === undefined) return undefined
  const host = webServer.host === '0.0.0.0' ? '127.0.0.1' : webServer.host
  const callback = new URL(`http://${host}:${String(webServer.port)}${MCP_OAUTH_CALLBACK_PATH}`)
  callback.searchParams.set('serverName', serverName)
  return { redirectUrl: callback.toString() }
}

/** OAuth status safe to expose to a management surface. */
export interface McpOAuthStatus {
  /** Whether OAuth is configured for this server. */
  configured: true
  /** Whether an access or refresh token is available to the live provider. */
  authorized: boolean
  /** Authorization URL awaiting user completion, when one was requested. */
  authorizationUrl?: string
  /** Last OAuth failure, without token or authorization-code contents. */
  error?: string
}

/** Browser-safe control face for one live MCP OAuth flow. */
export interface McpOAuthControl {
  /** Read current authorization state without exposing secrets. */
  getStatus(): McpOAuthStatus
  /** Observe authorization URL, token, and error transitions. */
  subscribe(listener: () => void): () => void
  /** Remove saved tokens and revoke the live authorization session. */
  logout(): Promise<void>
  /** Complete the pending authorization-code exchange. */
  completeAuthorization(code: string, state: string): Promise<void>
  /**
   * Override the OAuth redirect URL for the next authorization attempt with the
   * browser page origin the user reached the WebUI through. A tunnel
   * deployment's callback must land on the tunnel hostname, not the process
   * loopback the automatic config derived. The metadata `redirect_uris[0]`
   * updates in lockstep so dynamic (re)registration advertises the same URI.
   * @param serverName - stable local MCP namespace, included in the callback query.
   * @param publicOrigin - absolute http(s) origin from the browser.
   */
  applyPublicOrigin(serverName: string, publicOrigin: string): void
}

/** One model-facing MCP tool exposed through the management surface. */
export interface McpManagedTool {
  /** Server-qualified public tool name registered with the harness. */
  name: string
  /** MCP-provided description, or an empty string when the server omitted one. */
  description: string
  /** Whether the tool is currently registered for model use. */
  enabled: boolean
}

/** Process-local management controls for one MCP server. */
export interface McpOAuthServerControl {
  /** Request a fresh connection generation without waiting for it to succeed. */
  reconnect(): Promise<void>
  /** Whether the latest connection generation completed synchronization. */
  connected(): boolean
  /** List the server's most recently synchronized tools. */
  listTools(): readonly McpManagedTool[]
  /** Register or unregister one synchronized model-facing tool. */
  setToolEnabled(toolName: string, enabled: boolean): Promise<void>
}

/** One MCP server's status in the host management API. */
export interface McpOAuthEntry {
  /** Stable MCP server namespace. */
  serverName: string
  /** Public OAuth status, when this server uses OAuth. */
  status?: McpOAuthStatus
  /** Whether the latest connection generation completed synchronization. */
  connected: boolean
  /** Most recently synchronized model-facing tools for this server. */
  tools: readonly McpManagedTool[]
}

/** Host-side registry consumed by the API proxy and WebUI. */
export interface McpOAuthRegistry {
  /**
   * List all live MCP server instances, including servers without OAuth.
   * @returns detached, secret-free statuses ordered by server name.
   */
  list(): readonly McpOAuthEntry[]
  /**
   * Complete a callback when the redirect omitted serverName and exactly one flow is pending.
   * @param serverName - optional configured server namespace from the callback.
   * @param code - one-time authorization code.
   * @param state - callback state bound to the pending flow.
   */
  completePending(serverName: string | undefined, code: string, state: string): Promise<void>
  /**
   * Request a fresh connection generation for one MCP server.
   * @param serverName - configured MCP server namespace.
   * @param publicOrigin - the browser page origin the user reached the WebUI
   * through; when present, the OAuth redirect URL follows it so a tunnel
   * hostname receives the authorization callback instead of the process loopback.
   */
  reconnect(serverName: string, publicOrigin?: string): Promise<void>
  /**
   * Remove saved authorization and restart one OAuth-enabled server.
   * @param serverName - configured MCP server namespace.
   */
  logout(serverName: string): Promise<void>
  /**
   * Change whether one synchronized tool is registered for model use.
   * @param serverName - configured MCP server namespace.
   * @param toolName - server-qualified public tool name.
   * @param enabled - whether the tool should be registered.
   */
  setToolEnabled(serverName: string, toolName: string, enabled: boolean): Promise<void>
  /**
   * Attach OAuth controls to a registered MCP server.
   * @param serverName - configured MCP server namespace.
   * @param control - process-local authorization control.
   */
  attachOAuth(serverName: string, control: McpOAuthControl): void
  /**
   * Register a live server control.
   * @param serverName - configured MCP server namespace.
   * @param control - process-local authorization control, when configured.
   * @param server - process-local reconnect, status, and tool controls.
   * @returns disposer releasing the server namespace.
   */
  register(serverName: string, control: McpOAuthControl | undefined, server: McpOAuthServerControl): () => void
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Management controls for live MCP clients. */
    mcpOAuth: McpOAuthRegistry
  }
}

/** Callback used by the connection supervisor to wake a failed generation. */
export type OAuthAuthorizationCallback = () => void

/** OAuth state that survives a Host restart while keeping secrets out of config and API responses. */
export interface McpOAuthPersistedState {
  /** Dynamically registered client credentials, when the server requires them. */
  clientInformation?: OAuthClientInformationMixed
  /** Access and refresh tokens returned by the authorization server. */
  tokens?: OAuthTokens
}

/** Durable storage required by an OAuth provider for one server identity. */
export interface McpOAuthStateStore {
  /** Load the last committed client registration and token set. */
  load(): Promise<McpOAuthPersistedState | undefined>
  /** Commit the complete replacement state before the provider publishes it. */
  save(state: McpOAuthPersistedState): Promise<void>
}

const StoredClientInformation = z.object({
  client_id: z.string().min(1),
  client_secret: z.string().optional(),
  client_id_issued_at: z.number().optional(),
  client_secret_expires_at: z.number().optional(),
  token_endpoint_auth_method: z.string().optional(),
}).strict()

const StoredTokens = z.object({
  access_token: z.string().min(1),
  id_token: z.string().optional(),
  token_type: z.string().min(1),
  expires_in: z.number().optional(),
  scope: z.string().optional(),
  refresh_token: z.string().optional(),
}).strict()

const StoredState = z.object({
  version: z.literal(1),
  clientInformation: StoredClientInformation.optional(),
  tokens: StoredTokens.optional(),
}).strict()

function parseStoredState(value: string): McpOAuthPersistedState {
  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(value) as unknown
  } catch {
    throw new Error('MCP OAuth persisted state is not valid JSON')
  }
  const parsed = StoredState.safeParse(parsedJson)
  if (!parsed.success) throw new Error('MCP OAuth persisted state has an unsupported format')
  return {
    ...parsed.data.clientInformation === undefined ? {} : { clientInformation: parsed.data.clientInformation },
    ...parsed.data.tokens === undefined ? {} : { tokens: parsed.data.tokens },
  }
}

function serializeClientInformation(value: OAuthClientInformationMixed): Record<string, unknown> {
  return {
    client_id: value.client_id,
    ...value.client_secret === undefined ? {} : { client_secret: value.client_secret },
    ...value.client_id_issued_at === undefined ? {} : { client_id_issued_at: value.client_id_issued_at },
    ...value.client_secret_expires_at === undefined ? {} : { client_secret_expires_at: value.client_secret_expires_at },
    ...'token_endpoint_auth_method' in value && value.token_endpoint_auth_method !== undefined
      ? { token_endpoint_auth_method: value.token_endpoint_auth_method }
      : {},
  }
}

function serializeState(state: McpOAuthPersistedState): string {
  return JSON.stringify({
    version: 1,
    ...state.clientInformation === undefined ? {} : { clientInformation: serializeClientInformation(state.clientInformation) },
    ...state.tokens === undefined ? {} : { tokens: state.tokens },
  })
}

/** Preserve a refresh token when a token response rotates only the access token. */
function mergeTokens(previous: OAuthTokens | undefined, next: OAuthTokens): OAuthTokens {
  return {
    ...previous,
    ...next,
    ...next.refresh_token === undefined && previous?.refresh_token !== undefined
      ? { refresh_token: previous.refresh_token }
      : {},
  }
}

function stateReference(serverName: string, serverUrl: string, clientId: string | undefined): ReturnType<typeof credentialRef> {
  const identity = JSON.stringify([serverName, serverUrl, clientId ?? ''])
  const digest = createHash('sha256').update(identity).digest('hex').slice(0, 32).toUpperCase()
  return credentialRef('DSH_MCP_OAUTH_' + digest)
}

/**
 * Create credential-backed storage for one MCP endpoint and OAuth client identity.
 * The generated credential reference contains no server URL or secret.
 * @param credentials - provider owning the durable secret document.
 * @param serverName - stable local MCP namespace.
 * @param serverUrl - configured MCP endpoint.
 * @param clientId - static client id, when configured.
 * @returns storage that reads and commits the provider's complete OAuth state.
 */
export function createMcpOAuthStateStore(
  credentials: CredentialProvider,
  serverName: string,
  serverUrl: string,
  clientId?: string,
): McpOAuthStateStore {
  const reference = stateReference(serverName, serverUrl, clientId)
  return {
    load: async () => {
      const value = (await credentials.resolve(reference))?.value
      return value === undefined ? undefined : parseStoredState(value)
    },
    save: async (state) => { await credentials.set(reference, serializeState(state)) },
  }
}

/**
 * OAuth provider with process-local live state and optional credential-backed persistence.
 * Access tokens, refresh tokens, and dynamically registered client secrets never enter
 * Cordis config, settings, session logs, or the Web API.
 */
export class McpOAuthProvider implements OAuthClientProvider, McpOAuthControl {
  private metadata: OAuthClientMetadata
  private readonly staticClientId: string | undefined
  private readonly staticClientSecret: string | undefined
  private config: OAuthConfig
  private readonly onDiscovery: (() => void) | undefined
  private clientInfo: OAuthClientInformationMixed | undefined
  private tokenSet: OAuthTokens | undefined
  private discovery: OAuthDiscoveryState | undefined
  private discoveryNotified = false
  private verifier: string | undefined
  private pendingState: string | undefined
  private authorizationUrl: string | undefined
  private lastError: string | undefined
  private finishAuth: ((code: string) => Promise<void>) | undefined
  private readonly listeners = new Set<() => void>()
  private readonly stateStore: McpOAuthStateStore | undefined
  private readonly stateReady: Promise<void>
  /** Distinguishes an absent credential from a persisted OAuth record, including logout state. */
  private restoredRecord = false
  /** Prevents status consumers from treating an asynchronous restore as an unauthenticated state. */
  private stateLoaded: boolean
  private persistTail: Promise<void> = Promise.resolve()

  /**
   * @param config - resolved OAuth settings.
   * @param onAuthorization - wakes the supervisor after the code exchange completes.
   * @param clientSecret - resolved confidential-client secret, held only by this process.
   * @param onDiscovery - called once automatic discovery proves that this server
   * requires OAuth; manual configurations do not need this callback.
   * @param stateStore - optional durable store for registered client information and tokens.
   */
  constructor(
    config: OAuthConfig,
    private readonly onAuthorization: OAuthAuthorizationCallback,
    clientSecret?: string,
    onDiscovery?: () => void,
    stateStore?: McpOAuthStateStore,
  ) {
    this.config = config
    this.onDiscovery = onDiscovery
    const scopes = config.scopes ?? []
    const redirectUrl = new URL(config.redirectUrl)
    this.metadata = {
      redirect_uris: [redirectUrl.toString()],
      client_name: config.clientName ?? 'DeepSeek Harness MCP client',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: config.clientSecretEnv === undefined ? 'none' : 'client_secret_post',
      ...scopes.length === 0 ? {} : { scope: scopes.join(' ') },
    }
    this.staticClientId = config.clientId
    this.staticClientSecret = clientSecret
    if (this.staticClientId !== undefined) {
      this.clientInfo = {
        client_id: this.staticClientId,
        ...this.staticClientSecret === undefined ? {} : { client_secret: this.staticClientSecret },
      }
    }
    this.stateStore = stateStore
    this.stateLoaded = stateStore === undefined
    this.stateReady = stateStore === undefined ? Promise.resolve() : this.restoreState(stateStore)
  }

  /** @returns the redirect URI configured for this OAuth client. */
  get redirectUrl(): string {
    return this.config.redirectUrl
  }

  /**
   * Re-derive the redirect URL from a browser page origin so a tunnel hostname
   * receives the authorization callback instead of the process loopback the
   * automatic config derived at load. Called before a manual reconnect from the
   * WebUI; the SDK reads {@link redirectUrl} and {@link clientMetadata} live at
   * authorization time, so the next attempt uses the updated URI.
   * @param serverName - stable local MCP namespace, included in the callback query.
   * @param publicOrigin - absolute http(s) origin from the browser.
   */
  applyPublicOrigin(serverName: string, publicOrigin: string): void {
    const origin = new URL(publicOrigin)
    if (origin.protocol !== 'http:' && origin.protocol !== 'https:') {
      throw new TypeError(`MCP OAuth publicOrigin must be an http(s) URL, got ${publicOrigin}`)
    }
    const callback = new URL(`${origin.origin}${MCP_OAUTH_CALLBACK_PATH}`)
    callback.searchParams.set('serverName', serverName)
    const redirectUrl = callback.toString()
    this.config = { ...this.config, redirectUrl }
    this.metadata = { ...this.metadata, redirect_uris: [redirectUrl] }
  }

  /** @returns metadata used for dynamic client registration. */
  get clientMetadata(): OAuthClientMetadata {
    return this.metadata
  }

  /** @returns a state value for this in-memory authorization attempt. */
  state(): string {
    const state = randomUUID()
    this.pendingState = state
    return state
  }

  /** @returns the statically configured or dynamically registered client. */
  clientInformation(): OAuthClientInformationMixed | undefined | Promise<OAuthClientInformationMixed | undefined> {
    if (this.stateStore === undefined) return this.clientInfo
    return this.stateReady.then(() => this.clientInfo)
  }

  /**
   * Wait for durable state loading and report whether a persisted OAuth record
   * existed. An empty record after logout remains positive evidence that this
   * endpoint has an OAuth session, while an absent record does not.
   * @returns whether durable state identified this endpoint as OAuth-managed.
   */
  async restoreReady(): Promise<boolean> {
    await this.stateReady
    return this.restoredRecord
  }

  /** @param clientInformation - registration response committed for future sessions. */
  saveClientInformation(clientInformation: OAuthClientInformationMixed): void | Promise<void> {
    if (this.stateStore === undefined) {
      this.clientInfo = clientInformation
      return
    }
    return this.commitState(
      state => ({ ...state, clientInformation }),
      () => {
        this.clientInfo = clientInformation
        this.lastError = undefined
        this.publish()
      },
    )
  }

  /**
   * Cache SDK discovery state in memory and mark an automatic server as OAuth
   * protected. The state keeps reconnects from repeating metadata probes.
   * @param state - RFC 9728/RFC 8414 discovery result from the SDK.
   */
  saveDiscoveryState(state: OAuthDiscoveryState): void {
    this.discovery = state
    if (this.discoveryNotified) return
    this.discoveryNotified = true
    this.onDiscovery?.()
  }

  /** @returns cached discovery state for the current process session. */
  discoveryState(): OAuthDiscoveryState | undefined {
    return this.discovery
  }

  /** @returns the current token set, restored before the SDK uses it. */
  tokens(): OAuthTokens | undefined | Promise<OAuthTokens | undefined> {
    if (this.stateStore === undefined) return this.tokenSet
    return this.stateReady.then(() => this.tokenSet)
  }

  /** @param tokens - token set committed before the provider reports authorization. */
  saveTokens(tokens: OAuthTokens): void | Promise<void> {
    if (this.stateStore === undefined) {
      this.commitTokens(tokens)
      return
    }
    return this.commitState(
      state => ({ ...state, tokens: mergeTokens(state.tokens, tokens) }),
      (state) => { this.commitTokens(state.tokens ?? tokens) },
    )
  }

  /** Remove persisted tokens before the connection is restarted by the registry. */
  logout(): Promise<void> {
    return this.commitState(
      state => state.clientInformation === undefined ? {} : { clientInformation: state.clientInformation },
      () => {
        this.tokenSet = undefined
        this.authorizationUrl = undefined
        this.lastError = undefined
        this.verifier = undefined
        this.pendingState = undefined
        this.publish()
      },
    )
  }

  private currentPersistedState(): McpOAuthPersistedState {
    return {
      ...this.staticClientId === undefined && this.clientInfo !== undefined ? { clientInformation: this.clientInfo } : {},
      ...this.tokenSet === undefined ? {} : { tokens: this.tokenSet },
    }
  }

  private commitTokens(tokens: OAuthTokens): void {
    this.tokenSet = mergeTokens(this.tokenSet, tokens)
    this.authorizationUrl = undefined
    this.lastError = undefined
    this.publish()
  }

  private commitState(
    update: (state: McpOAuthPersistedState) => McpOAuthPersistedState,
    commit: (state: McpOAuthPersistedState) => void,
  ): Promise<void> {
    const store = this.stateStore
    if (store === undefined) {
      commit(update(this.currentPersistedState()))
      return Promise.resolve()
    }
    const run = this.persistTail.then(async () => {
      await this.stateReady
      const next = update(this.currentPersistedState())
      try {
        await store.save(next)
      } catch (error) {
        this.lastError = 'MCP OAuth saved authorization could not be written'
        this.publish()
        throw error
      }
      commit(next)
    })
    this.persistTail = run.catch(() => {
      // Keep later saves usable after one credential-provider write fails.
    })
    return run
  }

  private async restoreState(store: McpOAuthStateStore): Promise<void> {
    try {
      const state = await store.load()
      if (state === undefined) return
      this.restoredRecord = true
      if (this.staticClientId === undefined && state.clientInformation !== undefined) {
        this.clientInfo = state.clientInformation
      }
      this.tokenSet = state.tokens
    } catch {
      this.lastError = 'MCP OAuth saved authorization could not be loaded'
    } finally {
      this.stateLoaded = true
      this.publish()
    }
  }

  /** @param authorizationUrl - URL the WebUI should open for the user. */
  redirectToAuthorization(authorizationUrl: URL): void {
    const state = authorizationUrl.searchParams.get('state')
    if (state === null || state.length === 0 || state !== this.pendingState) {
      throw new Error('MCP OAuth authorization URL has no matching state')
    }
    this.authorizationUrl = authorizationUrl.toString()
    this.lastError = undefined
    this.publish()
  }

  /** @param codeVerifier - PKCE verifier held until the code exchange. */
  saveCodeVerifier(codeVerifier: string): void {
    this.verifier = codeVerifier
  }

  /** @returns the pending PKCE verifier. */
  codeVerifier(): string {
    if (this.verifier === undefined) throw new Error('MCP OAuth authorization has no pending PKCE verifier')
    return this.verifier
  }

  /**
   * Bind the transport-owned code exchange for the current generation.
   * @param finishAuth - transport-owned code exchange for the current generation.
   */
  bindFinishAuth(finishAuth: ((code: string) => Promise<void>) | undefined): void {
    this.finishAuth = finishAuth
  }

  /** @returns status excluding all OAuth secrets and codes. */
  getStatus(): McpOAuthStatus {
    return {
      configured: true,
      authorized: this.stateLoaded && this.tokenSet !== undefined,
      ...!this.stateLoaded || this.authorizationUrl === undefined ? {} : { authorizationUrl: this.authorizationUrl },
      ...this.lastError === undefined ? {} : { error: this.lastError },
    }
  }

  /** @param listener - called after a status transition. @returns disposer. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /**
   * @param code - one-time authorization code returned to the configured redirect URI.
   * @param state - callback state bound to the pending authorization attempt.
   */
  async completeAuthorization(code: string, state: string): Promise<void> {
    if (code.length === 0) throw new Error('MCP OAuth authorization code must be non-empty')
    if (state.length === 0 || state !== this.pendingState) throw new Error('MCP OAuth authorization state does not match')
    const finishAuth = this.finishAuth
    if (finishAuth === undefined) throw new Error('MCP OAuth has no pending authorization exchange')
    try {
      await finishAuth(code)
      this.verifier = undefined
      this.pendingState = undefined
      this.authorizationUrl = undefined
      this.lastError = undefined
      this.publish()
      this.onAuthorization()
    } catch (error) {
      this.lastError = 'MCP OAuth authorization failed'
      this.publish()
      throw error
    }
  }

  private publish(): void {
    for (const listener of this.listeners) listener()
  }
}

const oauthRegistries = new WeakMap<Context, McpOAuthRegistry>()

/**
 * Create the root registry and expose it through Cordis reflection.
 * @param ctx - context whose root owns the process-local registry.
 * @returns the existing or newly installed registry.
 */
export function ensureMcpOAuthRegistry(ctx: Context): McpOAuthRegistry {
  const root = ctx.root
  const existing = oauthRegistries.get(root) ?? root.get('mcpOAuth')
  if (existing !== undefined) return existing
  const records = new Map<string, { oauth?: McpOAuthControl; server: McpOAuthServerControl }>()
  const registry: McpOAuthRegistry = {
    list: () => [...records.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([serverName, record]) => ({
        serverName,
        ...record.oauth === undefined ? {} : { status: record.oauth.getStatus() },
        connected: record.server.connected(),
        tools: record.server.listTools().map(tool => ({ ...tool })),
      })),
    attachOAuth: (serverName, control) => {
      const record = records.get(serverName)
      if (record === undefined) throw new Error('MCP server ' + serverName + ' is not configured')
      record.oauth = control
    },
    completePending: async (serverName, code, state) => {
      if (serverName !== undefined) {
        const record = records.get(serverName)
        if (record === undefined || record.oauth === undefined) throw new Error(`MCP OAuth server "${serverName}" is not configured`)
        await record.oauth.completeAuthorization(code, state)
        return
      }
      const pending = [...records.entries()].filter(([, record]) => record.oauth?.getStatus().authorizationUrl !== undefined)
      if (pending.length !== 1) throw new Error('MCP OAuth callback does not identify one pending server')
      const candidate = pending[0]
      if (candidate === undefined) throw new Error('MCP OAuth callback does not identify one pending server')
      const oauth = candidate[1].oauth
      if (oauth === undefined) throw new Error('MCP OAuth callback does not identify one pending server')
      await oauth.completeAuthorization(code, state)
    },
    reconnect: async (serverName, publicOrigin) => {
      const record = records.get(serverName)
      if (record === undefined) throw new Error(`MCP server "${serverName}" is not configured`)
      if (publicOrigin !== undefined && record.oauth !== undefined) record.oauth.applyPublicOrigin(serverName, publicOrigin)
      await record.server.reconnect()
    },
    logout: async (serverName) => {
      const record = records.get(serverName)
      if (record === undefined || record.oauth === undefined) throw new Error(`MCP OAuth server "${serverName}" is not configured`)
      await record.oauth.logout()
      await record.server.reconnect()
    },
    setToolEnabled: async (serverName, toolName, enabled) => {
      const record = records.get(serverName)
      if (record === undefined) throw new Error(`MCP server "${serverName}" is not configured`)
      await record.server.setToolEnabled(toolName, enabled)
    },
    register: (serverName, control, server) => {
      if (records.has(serverName)) throw new Error(`MCP server "${serverName}" is already registered`)
      records.set(serverName, {
        server,
        ...control === undefined ? {} : { oauth: control },
      })
      return () => { records.delete(serverName) }
    },
  }
  oauthRegistries.set(root, registry)
  root.reflect.provide('mcpOAuth', registry)
  registerMcpOAuthCallbackRoute(root, registry)
  return registry
}

/**
 * Register the one process-local browser callback route for the OAuth registry.
 * The route accepts a server name, authorization code, and matching state;
 * completes the live exchange; and returns fixed text so neither the URL nor the response contains
 * OAuth credentials.
 * @param ctx - root context containing the optional WebServer service.
 * @param registry - registry receiving the callback completion.
 */
export function registerMcpOAuthCallbackRoute(ctx: Context, registry: McpOAuthRegistry): void {
  const webServer = ctx.get('webServer')
  if (webServer === undefined) return
  ctx.effect(() => webServer.register({
    kind: 'exact',
    path: MCP_OAUTH_CALLBACK_PATH,
    handler: (request, response) => { void handleOAuthCallback(request, response, registry) },
  }), 'mcp-client.oauth-callback')
}

async function handleOAuthCallback(
  request: IncomingMessage,
  response: ServerResponse,
  registry: McpOAuthRegistry,
): Promise<void> {
  const requestUrl = new URL(request.url ?? '/', 'http://dsh.internal')
  const serverName = requestUrl.searchParams.get('serverName') ?? undefined
  const code = requestUrl.searchParams.get('code')
  const state = requestUrl.searchParams.get('state')
  if (code === null || code.length === 0 || state === null || state.length === 0) {
    response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' })
    response.end('MCP OAuth callback is missing the authorization code or state')
    return
  }
  try {
    await registry.completePending(serverName, code, state)
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
    response.end('<!doctype html><title>Authorization complete</title><p>Authorization complete. You may close this window.</p>')
  } catch {
    response.writeHead(502, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
    response.end('MCP OAuth authorization failed')
  }
}
