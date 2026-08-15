/** MCP management API for OAuth-detected server status and runtime controls. */

import type { RpcRequest, RpcResponse } from './rpc.ts'

/** OAuth status for one configured MCP HTTP server. */
export interface McpOAuthView {
  /** Stable MCP server namespace. */
  serverName: string
  /** Whether an in-memory access or refresh token is available. */
  authorized: boolean
  /** URL to open when the server requested user authorization. */
  authorizationUrl?: string
  /** Last non-secret OAuth error. */
  error?: string
  /** Tools from the server's latest successful synchronization. */
  tools: McpToolView[]
}

/** One model-facing MCP tool shown in the OAuth management card. */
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
  /** List OAuth-enabled MCP server statuses without secrets. */
  oauth(request: RpcRequest<{}>): Promise<RpcResponse<{ servers: McpOAuthView[] }>>
  /** Request a fresh connection generation for one OAuth-detected server. */
  reconnect(request: RpcRequest<{ serverName: string }>): Promise<RpcResponse<{}>>
  /** Enable or disable one synchronized MCP tool for model use. */
  setToolEnabled(request: RpcRequest<{ serverName: string; toolName: string; enabled: boolean }>): Promise<RpcResponse<{}>>
}
