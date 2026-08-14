/** Wire schemas for MCP OAuth management methods. */

import { z } from 'zod'
import type { RequestPayload, ResponseValue } from './rpc-map.ts'
import type { Wire } from './rpc.schema.ts'
import type { McpOAuthView } from './mcp.ts'

/** MCP OAuth status view. */
export const mcpOAuthViewSchema = z.object({
  serverName: z.string().min(1),
  authorized: z.boolean(),
  authorizationUrl: z.url().optional(),
  error: z.string().optional(),
}) satisfies z.ZodType<Wire<McpOAuthView>>

/** MCP OAuth status request. */
export const mcpOauthRequestSchema = z.object({}) satisfies z.ZodType<Wire<RequestPayload<'mcp.oauth'>>>

/** MCP OAuth status response. */
export const mcpOauthValueSchema = z.object({
  servers: z.array(mcpOAuthViewSchema),
}) satisfies z.ZodType<Wire<ResponseValue<'mcp.oauth'>>>

/** MCP OAuth completion request. */
export const mcpOauthCompleteRequestSchema = z.object({
  serverName: z.string().min(1),
  code: z.string().min(1),
  state: z.string().min(1),
}) satisfies z.ZodType<Wire<RequestPayload<'mcp.oauthComplete'>>>

/** MCP OAuth completion response. */
export const mcpOauthCompleteValueSchema = z.object({}) satisfies z.ZodType<Wire<ResponseValue<'mcp.oauthComplete'>>>
