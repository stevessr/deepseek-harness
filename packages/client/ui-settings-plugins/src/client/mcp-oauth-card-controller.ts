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
  /** Whether the host holds an access or refresh token in memory. */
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

/** Callback raised once the Host reports a server with an authorization URL ready to open. */
export type McpOAuthAuthorizationNotice = (serverName: string) => void

/** Poll cadence for MCP status transitions that happen outside the settings page. */
const STATUS_POLL_MS = 2500

/** Maintains sanitized MCP status and emits authorization notices. */
export class McpOAuthCardController {
  private readonly store = createSnapshotStore<McpOAuthCardState>({
    loading: false,
    unavailable: false,
    servers: [],
  })
  private generation = 0
  private announcedUnauthorizedServers = new Set<string>()
  private pollTimer: ReturnType<typeof setTimeout> | undefined
  private polling = false

  /**
   * @param api - host API client used for status and runtime actions.
   * @param onAuthorizationRequired - raised once per server whose authorization URL becomes available.
   */
  constructor(
    private readonly api: Pick<IApiClient, 'mcp'>,
    private readonly onAuthorizationRequired: McpOAuthAuthorizationNotice = () => {},
  ) {}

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
      await this.api.mcp.reconnect({ serverName })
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
    await this.runAuthorizationAction(serverName, () => this.api.mcp.reconnect({ serverName }))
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
    const next = new Set<string>()
    for (const server of servers) {
      // The notice accompanies the frame-wide authorize button, so it fires
      // only once a URL the user can actually open exists.
      if (server.oauth === false || server.authorized || server.authorizationUrl === undefined) continue
      next.add(server.serverName)
      if (!this.announcedUnauthorizedServers.has(server.serverName)) {
        this.onAuthorizationRequired(server.serverName)
      }
    }
    this.announcedUnauthorizedServers = next
  }

  private stopPolling(): void {
    this.polling = false
    if (this.pollTimer !== undefined) {
      clearTimeout(this.pollTimer)
      this.pollTimer = undefined
    }
  }
}
