/** Client controller for the process-local MCP OAuth management card. */

import type { IApiClient } from '@deepseek-ai/dsh-client-connection/client'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'

/** One OAuth-enabled MCP server's sanitized status. */
export interface McpOAuthServerState {
  /** Stable server namespace. */
  serverName: string
  /** Whether the host holds an access or refresh token in memory. */
  authorized: boolean
  /** Authorization URL returned by the host, when pending. */
  authorizationUrl?: string
  /** Fixed, non-secret failure message. */
  error?: string
}

/** Snapshot rendered by the MCP OAuth card. */
export interface McpOAuthCardState {
  /** Whether the initial or latest status request is in flight. */
  loading: boolean
  /** Whether the latest status request failed. */
  unavailable: boolean
  /** Sanitized OAuth server statuses. */
  servers: readonly McpOAuthServerState[]
  /** Server currently exchanging a callback code. */
  completingServer?: string
}

/** Registration-side face for the card slot. */
export interface McpOAuthCardFace {
  hooks: {
    mcpOAuthCard: SnapshotStore<McpOAuthCardState>
  }
  /** Re-read all OAuth statuses from the host. */
  refresh: () => void
  /** Complete a callback code without retaining it in the controller. */
  complete: (serverName: string, code: string, state: string) => void
}

/** Callback raised when the Host reports a server waiting for authorization. */
export type McpOAuthAuthorizationNotice = (serverName: string) => void

/** Poll cadence for OAuth status transitions that happen outside the settings page. */
const STATUS_POLL_MS = 2500

/** Maintains sanitized OAuth status and emits authorization notices. */
export class McpOAuthCardController {
  private readonly store = createSnapshotStore<McpOAuthCardState>({
    loading: true,
    unavailable: false,
    servers: [],
  })
  private generation = 0
  private announcedUnauthorizedServers = new Set<string>()
  private pollTimer: ReturnType<typeof setTimeout> | undefined
  private polling = false

  /**
   * @param api - host API client used for status and code completion.
   * @param onAuthorizationRequired - raised once per newly discovered unauthorized server.
   */
  constructor(
    private readonly api: Pick<IApiClient, 'mcp'>,
    private readonly onAuthorizationRequired: McpOAuthAuthorizationNotice = () => {},
  ) {
    void this.read()
  }

  /**
   * Return the sanitized status controls consumed by the renderer.
   * @returns the slot face consumed by the React renderer.
   */
  inject(): McpOAuthCardFace {
    return {
      hooks: { mcpOAuthCard: this.store },
      refresh: () => { void this.read() },
      complete: (serverName, code, state) => { void this.completeAuthorization(serverName, code, state) },
    }
  }

  /**
   * Start background status polling and return its disposer.
   * @returns disposer that stops the polling timer.
   */
  startPolling(): () => void {
    if (this.polling) return () => { this.stopPolling() }
    this.polling = true
    const schedule = (): void => {
      if (!this.polling) return
      this.pollTimer = setTimeout(() => {
        this.pollTimer = undefined
        if (!this.polling) return
        void this.read().finally(schedule)
      }, STATUS_POLL_MS)
    }
    schedule()
    return () => { this.stopPolling() }
  }

  /** Stop polling and ignore settlements from requests already in flight. */
  dispose(): void {
    this.stopPolling()
    this.generation += 1
  }

  private async read(): Promise<void> {
    const generation = ++this.generation
    this.store.set({ ...this.store.getSnapshot(), loading: true, unavailable: false })
    try {
      const response = await this.api.mcp.oauth({})
      if (generation !== this.generation) return
      if (!response.result.ok) {
        this.announcedUnauthorizedServers.clear()
        this.store.set({ loading: false, unavailable: true, servers: [] })
        return
      }
      this.announceUnauthorizedServers(response.result.value.servers)
      this.store.set({ loading: false, unavailable: false, servers: response.result.value.servers })
    } catch {
      if (generation === this.generation) {
        this.announcedUnauthorizedServers.clear()
        this.store.set({ loading: false, unavailable: true, servers: [] })
      }
    }
  }

  private async completeAuthorization(serverName: string, code: string, state: string): Promise<void> {
    if (code.length === 0 || state.length === 0) return
    this.store.set({ ...this.store.getSnapshot(), completingServer: serverName })
    try {
      await this.api.mcp.oauthComplete({ serverName, code, state })
    } finally {
      // The code is not copied into state; refresh is the only post-exchange read.
      await this.read()
    }
  }

  private announceUnauthorizedServers(servers: readonly McpOAuthServerState[]): void {
    const next = new Set<string>()
    for (const server of servers) {
      if (server.authorized) continue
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
