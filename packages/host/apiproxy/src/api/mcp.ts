/** MCP management API: OAuth status and one-time authorization completion. */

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
}

/** MCP management methods exposed to the WebUI. */
export interface McpApi {
  /** List OAuth-enabled MCP server statuses without secrets. */
  oauth(request: RpcRequest<{}>): Promise<RpcResponse<{ servers: McpOAuthView[] }>>
  /** Exchange one callback authorization code; the code is never logged or persisted. */
  oauthComplete(request: RpcRequest<{ serverName: string; code: string; state: string }>): Promise<RpcResponse<{}>>
}
