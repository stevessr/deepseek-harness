/** Staged settings controller for user-managed MCP server entries. */

import type { SettingsScope } from '@deepseek-ai/dsh-client-runtime/client'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'

/** MCP OAuth settings edited by the browser form. */
export interface McpOAuthDraft {
  redirectUrl: string
  clientName?: string
  clientId?: string
  clientSecretEnv?: string
  scopes: string[]
}

/** One stdio or Streamable HTTP server edited by the browser form. */
export interface McpServerDraft {
  transport: 'stdio' | 'streamable-http'
  serverName: string
  command?: string
  args?: string[]
  env?: Record<string, string>
  cwd?: string
  url?: string
  headers?: Record<string, string>
  oauth?: McpOAuthDraft
  toolCallTimeoutMs: number
  failOnStartupError: boolean
  reconnect: {
    enabled: boolean
    initialDelayMs: number
    maxDelayMs: number
    maxAttempts: number
  }
}

/** Partial edit that can explicitly remove a transport-specific property. */
export type McpServerPatch = {
  [K in keyof McpServerDraft]?: McpServerDraft[K] | undefined
}

/** Settings document stored by the MCP host plugin. */
export interface McpSettingsDocument {
  servers: McpServerDraft[]
}

/** Snapshot rendered by the custom MCP settings section. */
export interface McpSettingsState {
  available: boolean
  writable: boolean
  dirty: boolean
  invalid: boolean
  saving: boolean
  failed: boolean
  servers: readonly McpServerDraft[]
}

/** Browser actions and reactive hook exposed to the settings component. */
export interface McpSettingsFace {
  hooks: { mcpSettings: SnapshotStore<McpSettingsState> }
  add: (transport: McpServerDraft['transport']) => void
  edit: (index: number, patch: McpServerPatch) => void
  remove: (index: number) => void
  save: () => void
  discard: () => void
}

const DEFAULT_TIMEOUT_MS = 60_000
const DEFAULT_RECONNECT = Object.freeze({ enabled: true, initialDelayMs: 500, maxDelayMs: 30_000, maxAttempts: 10 })
const SERVER_NAME_PATTERN = /^[A-Za-z0-9_-]{1,32}$/

/**
 * Build a complete draft with transport-specific defaults.
 * @param transport - Transport-specific form to initialize.
 * @param index - Position used to generate a stable initial server name.
 * @returns A complete draft suitable for staged editing.
 */
export function newMcpServer(transport: McpServerDraft['transport'], index: number): McpServerDraft {
  const common = {
    serverName: `mcp-${String(index + 1)}`,
    toolCallTimeoutMs: DEFAULT_TIMEOUT_MS,
    failOnStartupError: false,
    reconnect: { ...DEFAULT_RECONNECT },
  }
  return transport === 'stdio'
    ? { ...common, transport, command: '', args: [], env: {}, cwd: '' }
    : { ...common, transport, url: '', headers: {} }
}

function cloneServers(value: unknown): McpServerDraft[] {
  if (!isRecord(value) || !Array.isArray(value.servers)) return []
  return value.servers.filter(isRecord).map(server => structuredClone(server) as unknown as McpServerDraft)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validNumber(value: unknown, min: number, max: number, integer = false): boolean {
  return typeof value === 'number'
    && Number.isFinite(value)
    && value >= min
    && value <= max
    && (!integer || Number.isSafeInteger(value))
}

function applyPatch(server: McpServerDraft, patch: McpServerPatch): McpServerDraft {
  const next: Record<string, unknown> = { ...server }
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) Reflect.deleteProperty(next, key)
    else next[key] = structuredClone(value)
  }
  return next as unknown as McpServerDraft
}

/**
 * Validate the complete draft before enabling Save.
 * @param servers - Draft entries currently held by the form.
 * @returns Whether every entry can be submitted to the host settings schema.
 */
export function validateMcpServers(servers: readonly McpServerDraft[]): boolean {
  const names = new Set<string>()
  for (const server of servers) {
    if (!SERVER_NAME_PATTERN.test(server.serverName) || names.has(server.serverName)) return false
    names.add(server.serverName)
    if (server.transport === 'stdio') {
      if (typeof server.command !== 'string' || server.command.trim() === '') return false
    } else {
      try {
        const url = new URL(server.url ?? '')
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
      } catch {
        return false
      }
      if (server.oauth !== undefined) {
        try {
          const redirect = new URL(server.oauth.redirectUrl)
          if (redirect.protocol !== 'http:' && redirect.protocol !== 'https:') return false
        } catch {
          return false
        }
        if (server.oauth.clientSecretEnv !== undefined
          && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(server.oauth.clientSecretEnv)) return false
        if (server.oauth.clientSecretEnv !== undefined
          && (server.oauth.clientId === undefined || server.oauth.clientId.trim() === '')) return false
        if (server.failOnStartupError) return false
      }
    }
    if (!validNumber(server.toolCallTimeoutMs, 1, 2_147_483_647)) return false
    if (!isRecord(server.reconnect)) return false
    if (!validNumber(server.reconnect.initialDelayMs, 1, 2_147_483_647)
      || !validNumber(server.reconnect.maxDelayMs, 1, 2_147_483_647)
      || server.reconnect.initialDelayMs > server.reconnect.maxDelayMs
      || !validNumber(server.reconnect.maxAttempts, 1, Number.MAX_SAFE_INTEGER, true)) return false
  }
  return true
}

/** Controller implementing staged MCP settings writes. */
export class McpSettingsController {
  private readonly store: SnapshotStore<McpSettingsState>
  private drafts: McpServerDraft[] = []
  private dirty = false
  private saving = false
  private failed = false

  /** @param scope - the client settings scope for the `mcp` namespace. */
  constructor(private readonly scope: SettingsScope<McpSettingsDocument>) {
    this.drafts = cloneServers(scope.getSnapshot().value)
    this.store = createSnapshotStore(this.projection())
    scope.subscribe(() => {
      if (!this.dirty) this.drafts = cloneServers(scope.getSnapshot().value)
      this.store.set(this.projection())
    })
  }

  /**
   * Return the face consumed by the pure settings component.
   * @returns The browser actions and reactive snapshot hook.
   */
  inject(): McpSettingsFace {
    return {
      hooks: { mcpSettings: this.store },
      add: (transport) => {
        this.drafts = [...this.drafts, newMcpServer(transport, this.drafts.length)]
        this.dirty = true
        this.failed = false
        this.store.set(this.projection())
      },
      edit: (index, patch) => {
        const current = this.drafts[index]
        if (current === undefined) return
        this.drafts = this.drafts.map((server, at) => at === index ? applyPatch(server, patch) : server)
        this.dirty = true
        this.failed = false
        this.store.set(this.projection())
      },
      remove: (index) => {
        this.drafts = this.drafts.filter((_, at) => at !== index)
        this.dirty = true
        this.failed = false
        this.store.set(this.projection())
      },
      save: () => { void this.save() },
      discard: () => {
        this.drafts = cloneServers(this.scope.getSnapshot().value)
        this.dirty = false
        this.failed = false
        this.store.set(this.projection())
      },
    }
  }

  private projection(): McpSettingsState {
    const snapshot = this.scope.getSnapshot()
    return {
      available: snapshot.status === 'ready',
      writable: snapshot.writable,
      dirty: this.dirty,
      invalid: this.dirty && !validateMcpServers(this.drafts),
      saving: this.saving,
      failed: this.failed,
      servers: this.drafts,
    }
  }

  private async save(): Promise<void> {
    if (this.saving || !this.dirty || !validateMcpServers(this.drafts)) return
    const snapshot = this.scope.getSnapshot()
    if (snapshot.status !== 'ready' || !snapshot.writable) return
    this.saving = true
    this.failed = false
    this.store.set(this.projection())
    try {
      await this.scope.set('servers', structuredClone(this.drafts))
      this.dirty = false
    } catch {
      this.failed = true
    } finally {
      this.saving = false
      this.store.set(this.projection())
    }
  }
}
