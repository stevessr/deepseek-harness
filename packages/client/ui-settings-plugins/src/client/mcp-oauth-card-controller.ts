/** Client controller for the MCP management panel. */

import type { IApiClient } from '@deepseek-ai/dsh-client-connection/client'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'

/** One synchronized model-facing MCP tool. */
export interface McpOAuthToolState {
  /** Server-qualified public tool name. */
  name: string
  /** MCP-provided description, or an empty string. */
  description: string
  /** Whether the tool is registered for model use. */
  enabled: boolean
}

/** One live MCP server's sanitized status. */
export interface McpOAuthServerState {
  /** Stable server namespace. */
  serverName: string
  /** Whether this server uses OAuth 2.0 authorization. */
  oauth: boolean
  /** Whether the latest connection generation completed synchronization. */
  connected: boolean
  /** Whether the host has a usable access or refresh token. */
  authorized: boolean
  /** Authorization URL returned by the host, when pending. */
  authorizationUrl?: string
  /** Fixed, non-secret failure message. */
  error?: string
  /** Tools from the server's latest successful synchronization. */
  tools: readonly McpOAuthToolState[]
}

/** Snapshot rendered by the MCP OAuth card. */
export interface McpOAuthCardState {
  /** Whether the latest status request is in flight. */
  loading: boolean
  /** Whether the latest status request failed. */
  unavailable: boolean
  /** Sanitized MCP server statuses. */
  servers: readonly McpOAuthServerState[]
  /** Server whose connection generation is being restarted. */
  reconnectingServer?: string
  /** Server whose OAuth login or logout is being processed. */
  authenticatingServer?: string
  /** Tool whose model-use selection is being updated. */
  updatingTool?: { serverName: string; toolName: string }
}

/** Registration-side face for the card slot. */
export interface McpOAuthCardFace {
  hooks: {
    mcpOAuthCard: SnapshotStore<McpOAuthCardState>
  }
  /** Re-read all MCP statuses from the host. */
  refresh: () => void
  /** Request a fresh connection generation for one server. */
  reconnect: (serverName: string) => void
  /** Start OAuth login for one server by requesting a fresh connection. */
  login: (serverName: string) => void
  /** Remove saved OAuth authorization for one server. */
  logout: (serverName: string) => void
  /** Enable or disable one server-provided tool for model use. */
  setToolEnabled: (serverName: string, toolName: string, enabled: boolean) => void
}

/** Callback raised once per pending server until its authorization state changes. */
export type McpOAuthAuthorizationNotice = (serverName: string) => void

/** Poll cadence for MCP status transitions that happen outside the settings page. */
const STATUS_POLL_MS = 2500

/**
 * The browser page origin the user reached the WebUI through, when it is a
 * usable absolute http(s) origin. A tunnel deployment's OAuth callback must
 * land on the tunnel hostname, not the process loopback the Host derived, so
 * the controller forwards it on reconnect. Omitted on `null` origins (sandboxed
 * pages) and non-browser contexts, letting the Host keep its loopback redirect.
 * @returns a `publicOrigin` field spread into the reconnect payload, or empty.
 */
function publicOriginField(): { publicOrigin?: string } {
  const origin = (globalThis as { location?: { origin?: string } }).location?.origin
  return origin === undefined || origin === 'null' ? {} : { publicOrigin: origin }
}

/** Browser storage key for non-secret authorization notice state. */
const AUTHORIZATION_NOTICE_STORAGE_KEY = 'dsh.mcp.oauth.authorization-notices.v1'

/** Storage used only to suppress duplicate non-secret authorization notices. */
interface AuthorizationNoticeStore {
  /** Load server names that have already produced a notice. */
  load(): readonly string[]
  /** Save the current set of server names. */
  save(serverNames: readonly string[]): void
}

/** Use local storage when available; an in-memory fallback still suppresses one session. */
function browserAuthorizationNoticeStore(): AuthorizationNoticeStore | undefined {
  let storage: Storage
  try {
    storage = window.localStorage
  } catch {
    // Browser privacy settings can deny storage access; in-memory deduplication remains available.
    return undefined
  }
  return {
    load: () => {
      try {
        const raw = storage.getItem(AUTHORIZATION_NOTICE_STORAGE_KEY)
        if (raw === null) return []
        const parsed: unknown = JSON.parse(raw)
        if (!Array.isArray(parsed)) return []
        return parsed.filter((value): value is string => typeof value === 'string' && value.length > 0)
      } catch {
        // A stale or inaccessible browser entry must not block the OAuth card.
        return []
      }
    },
    save: (serverNames) => {
      try {
        storage.setItem(AUTHORIZATION_NOTICE_STORAGE_KEY, JSON.stringify([...serverNames].sort()))
      } catch {
        // Storage writes are best effort; the controller's in-memory set remains authoritative for this instance.
      }
    },
  }
}

/** Maintains sanitized MCP status and emits authorization notices. */
export class McpOAuthCardController {
  private readonly store = createSnapshotStore<McpOAuthCardState>({
    loading: false,
    unavailable: false,
    servers: [],
  })
  private generation = 0
  private announcedUnauthorizedServers: Set<string>
  private pollTimer: ReturnType<typeof setTimeout> | undefined
  private polling = false

  /**
   * @param api - host API client used for status and runtime actions.
   * @param onAuthorizationRequired - raised once per pending server whose authorization URL becomes available.
   * @param noticeStore - optional persistence for non-secret notice deduplication.
   */
  constructor(
    private readonly api: Pick<IApiClient, 'mcp'>,
    private readonly onAuthorizationRequired: McpOAuthAuthorizationNotice = () => {},
    private readonly noticeStore: AuthorizationNoticeStore | undefined = browserAuthorizationNoticeStore(),
  ) {
    this.announcedUnauthorizedServers = new Set(this.noticeStore?.load() ?? [])
  }

  /**
   * Return the sanitized status controls consumed by the renderer.
   * @returns the slot face consumed by the React renderer.
   */
  inject(): McpOAuthCardFace {
    return {
      hooks: { mcpOAuthCard: this.store },
      refresh: () => { void this.read() },
      reconnect: (serverName) => { void this.reconnect(serverName) },
      login: (serverName) => { void this.login(serverName) },
      logout: (serverName) => { void this.logout(serverName) },
      setToolEnabled: (serverName, toolName, enabled) => { void this.setToolEnabled(serverName, toolName, enabled) },
    }
  }

  /**
   * Start deferred background status polling and return its disposer. The first
   * request runs on a timer rather than during plugin construction, so OAuth
   * status can never delay Settings or the rest of the Web UI from mounting.
   * @returns disposer that stops the polling timer.
   */
  startPolling(): () => void {
    if (this.polling) return () => { this.stopPolling() }
    this.polling = true
    this.schedulePoll(0)
    return () => { this.stopPolling() }
  }

  /** Stop polling and ignore settlements from requests already in flight. */
  dispose(): void {
    this.stopPolling()
    this.generation += 1
  }

  private schedulePoll(delayMs: number): void {
    if (!this.polling) return
    this.pollTimer = setTimeout(() => {
      this.pollTimer = undefined
      if (!this.polling) return
      void this.read().finally(() => { this.schedulePoll(STATUS_POLL_MS) })
    }, delayMs)
  }

  private async read(): Promise<void> {
    const generation = ++this.generation
    this.store.set({ ...this.store.getSnapshot(), loading: true, unavailable: false })
    try {
      const response = await this.api.mcp.oauth({})
      if (generation !== this.generation) return
      if (!response.result.ok) {
        this.store.set({ ...this.store.getSnapshot(), loading: false, unavailable: true })
        return
      }
      this.announceUnauthorizedServers(response.result.value.servers)
      this.store.set({
        ...this.store.getSnapshot(),
        loading: false,
        unavailable: false,
        servers: response.result.value.servers,
      })
    } catch {
      if (generation === this.generation) {
        this.store.set({ ...this.store.getSnapshot(), loading: false, unavailable: true })
      }
    }
  }

  private async reconnect(serverName: string): Promise<void> {
    this.store.set({ ...this.store.getSnapshot(), reconnectingServer: serverName })
    try {
      await this.api.mcp.reconnect({ serverName, ...publicOriginField() })
    } catch {
      // The following status read owns visible failure state; a slot action is fire-and-forget.
    } finally {
      const current = this.store.getSnapshot()
      if (current.reconnectingServer === serverName) {
        const { reconnectingServer: _reconnectingServer, ...withoutAction } = current
        this.store.set(withoutAction)
      }
      await this.read()
    }
  }

  private async login(serverName: string): Promise<void> {
    await this.runAuthorizationAction(serverName, () => this.api.mcp.reconnect({ serverName, ...publicOriginField() }))
  }

  private async logout(serverName: string): Promise<void> {
    await this.runAuthorizationAction(serverName, () => this.api.mcp.logout({ serverName }))
  }

  private async runAuthorizationAction(serverName: string, action: () => Promise<unknown>): Promise<void> {
    this.store.set({ ...this.store.getSnapshot(), authenticatingServer: serverName })
    try {
      await action()
    } catch {
      // The following status read owns visible failure state; a slot action is fire-and-forget.
    } finally {
      const current = this.store.getSnapshot()
      if (current.authenticatingServer === serverName) {
        const { authenticatingServer: _authenticatingServer, ...withoutAction } = current
        this.store.set(withoutAction)
      }
      await this.read()
    }
  }

  private async setToolEnabled(serverName: string, toolName: string, enabled: boolean): Promise<void> {
    const updatingTool = { serverName, toolName }
    this.store.set({ ...this.store.getSnapshot(), updatingTool })
    try {
      await this.api.mcp.setToolEnabled({ serverName, toolName, enabled })
    } catch {
      // The following status read owns visible failure state; a slot action is fire-and-forget.
    } finally {
      const current = this.store.getSnapshot()
      const isCurrent = current.updatingTool?.serverName === serverName && current.updatingTool.toolName === toolName
      if (isCurrent) {
        const { updatingTool: _updatingTool, ...withoutAction } = current
        this.store.set(withoutAction)
      }
      await this.read()
    }
  }

  private announceUnauthorizedServers(servers: readonly McpOAuthServerState[]): void {
    const knownServers = new Set<string>()
    const next = new Set(this.announcedUnauthorizedServers)
    for (const server of servers) {
      knownServers.add(server.serverName)
      // The notice accompanies the frame-wide authorize button, so it fires
      // only once a URL the user can actually open exists.
      if (!server.oauth || server.authorized || server.authorizationUrl === undefined) {
        next.delete(server.serverName)
        continue
      }
      if (!next.has(server.serverName)) {
        next.add(server.serverName)
        this.onAuthorizationRequired(server.serverName)
      }
    }
    // A removed server should not suppress a future notice if the same name is
    // later assigned to a new MCP configuration.
    for (const serverName of next) {
      if (!knownServers.has(serverName)) next.delete(serverName)
    }
    this.announcedUnauthorizedServers = next
    this.noticeStore?.save([...next])
  }

  private stopPolling(): void {
    this.polling = false
    if (this.pollTimer !== undefined) {
      clearTimeout(this.pollTimer)
      this.pollTimer = undefined
    }
  }
}
