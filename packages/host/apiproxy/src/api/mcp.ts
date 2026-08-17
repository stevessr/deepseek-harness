/** MCP management API for live server status and runtime controls. */

import type { RpcRequest, RpcResponse } from './rpc.ts'

/** Sanitized status for one live MCP server. */
export interface McpOAuthView {
  /** Stable MCP server namespace. */
  serverName: string
  /** Whether this server uses OAuth 2.0 authorization. */
  oauth: boolean
  /** Whether the latest connection generation completed synchronization. */
  connected: boolean
  /** Whether an access or refresh token is available; false for standard servers. */
  authorized: boolean
  /** URL to open when the server requested user authorization. */
  authorizationUrl?: string
  /** Last non-secret OAuth error. */
  error?: string
  /** Tools from the server's latest successful synchronization. */
  tools: McpToolView[]
}

/** One model-facing MCP tool shown in the management panel. */
export interface McpToolView {
  /** Server-qualified public tool name. */
  name: string
  /** MCP-provided tool description, or an empty string. */
  description: string
  /** Whether the tool is currently registered for model use. */
  enabled: boolean
}

/** MCP management methods exposed to the WebUI. */
export interface McpApi {
  /** List live MCP server statuses without secrets. */
  oauth(request: RpcRequest<{}>): Promise<RpcResponse<{ servers: McpOAuthView[] }>>
  /**
   * Request a fresh connection generation for one MCP server. A browser-driven
   * `publicOrigin` (the page origin the user reached the WebUI through) lets the
   * OAuth redirect URL follow a tunnel hostname instead of the process loopback.
   */
  reconnect(request: RpcRequest<{ serverName: string; publicOrigin?: string }>): Promise<RpcResponse<{}>>
  /** Remove saved authorization and restart one OAuth-enabled server. */
  logout(request: RpcRequest<{ serverName: string }>): Promise<RpcResponse<{}>>
  /** Enable or disable one synchronized MCP tool for model use. */
  setToolEnabled(request: RpcRequest<{ serverName: string; toolName: string; enabled: boolean }>): Promise<RpcResponse<{}>>
}
