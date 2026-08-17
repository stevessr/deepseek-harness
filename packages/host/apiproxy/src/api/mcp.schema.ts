/** Wire schemas for MCP status and runtime management methods. */

import { z } from 'zod'
import type { RequestPayload, ResponseValue } from './rpc-map.ts'
import type { Wire } from './rpc.schema.ts'
import type { McpOAuthView, McpToolView } from './mcp.ts'

/** MCP tool view. */
export const mcpToolViewSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  enabled: z.boolean(),
}) satisfies z.ZodType<Wire<McpToolView>>

/** MCP server status view. */
export const mcpOAuthViewSchema = z.object({
  serverName: z.string().min(1),
  oauth: z.boolean(),
  connected: z.boolean(),
  authorized: z.boolean(),
  authorizationUrl: z.url().optional(),
  error: z.string().optional(),
  tools: z.array(mcpToolViewSchema),
}) satisfies z.ZodType<Wire<McpOAuthView>>

/** MCP management status request. */
export const mcpOauthRequestSchema = z.object({}) satisfies z.ZodType<Wire<RequestPayload<'mcp.oauth'>>>

/** MCP management status response. */
export const mcpOauthValueSchema = z.object({
  servers: z.array(mcpOAuthViewSchema),
}) satisfies z.ZodType<Wire<ResponseValue<'mcp.oauth'>>>

/** MCP reconnect request. */
export const mcpReconnectRequestSchema = z.object({
  serverName: z.string().min(1),
  // The browser page origin the user reached the WebUI through; when present the
  // OAuth redirect URL follows it so a tunnel hostname (not the process
  // loopback) receives the authorization callback. Omitted on non-browser or
  // loopback access, keeping the prior loopback redirect.
  publicOrigin: z.string().optional(),
}) satisfies z.ZodType<Wire<RequestPayload<'mcp.reconnect'>>>

/** MCP reconnect response. */
export const mcpReconnectValueSchema = z.object({}) satisfies z.ZodType<Wire<ResponseValue<'mcp.reconnect'>>>

/** MCP logout request. */
export const mcpLogoutRequestSchema = z.object({
  serverName: z.string().min(1),
}) satisfies z.ZodType<Wire<RequestPayload<'mcp.logout'>>>

/** MCP logout response. */
export const mcpLogoutValueSchema = z.object({}) satisfies z.ZodType<Wire<ResponseValue<'mcp.logout'>>>

/** MCP tool selection request. */
export const mcpSetToolEnabledRequestSchema = z.object({
  serverName: z.string().min(1),
  toolName: z.string().min(1),
  enabled: z.boolean(),
}) satisfies z.ZodType<Wire<RequestPayload<'mcp.setToolEnabled'>>>

/** MCP tool selection response. */
export const mcpSetToolEnabledValueSchema = z.object({}) satisfies z.ZodType<Wire<ResponseValue<'mcp.setToolEnabled'>>>
