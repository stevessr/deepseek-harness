/** Browser-safe wire contract for the loopback interactive terminal bridge. */

import type { Branded } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { z } from 'zod'

/** Opaque identity minted by the terminal registry and carried to the browser. */
export type WebTerminalId = Branded<'WebTerminalId'>

/** Top-level process state projected onto the browser wire. */
export type WebTerminalStatus =
  | { kind: 'running' }
  | { kind: 'exited'; exitCode: number | null; signal: string | null }

/** Browser-safe summary of one terminal session. */
export interface WebTerminalView {
  terminalId: WebTerminalId
  name?: string
  type: string
  pid?: number
  status: WebTerminalStatus
}

/** Initial terminal creation result. */
export interface WebTerminalOpenView extends WebTerminalView {
  /** Sanitized startup text retained for line-oriented consumers. */
  motd: string
  /** Raw startup bytes for the browser terminal emulator. */
  initialOutput: string
  /** Cursor after the returned startup output. */
  outputCursor: number
  /** Whether the startup output was clipped by the raw-output bound. */
  outputTruncated: boolean
}

/** Incremental raw PTY output for one browser cursor. */
export interface WebTerminalReadOutputView {
  /** Raw output chunks in PTY delivery order. */
  chunks: string[]
  /** Cursor to send with the next read. */
  cursor: number
  /** Whether output before the returned chunks was dropped. */
  truncated: boolean
}

/** Acknowledgement of one browser-requested viewport resize. */
export interface WebTerminalResizeView {
  resized: true
}

/** Bounded retained output page. */
export interface WebTerminalReadView {
  text: string
  totalLines: number
  lineBegin: number
  lineEnd: number
  truncated: boolean
}

/** Loopback terminal bridge request schemas. */
export const terminalOpenRequestSchema = z.object({
  sessionId: z.string().min(1),
  type: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  cwd: z.string().min(1).optional(),
})

/** Validate one raw-input request at the host wire boundary. */
export const terminalWriteRequestSchema = z.object({
  sessionId: z.string().min(1),
  terminalId: z.string().min(1),
  data: z.string().max(64 * 1024),
})

/** Validate one bounded-scrollback request at the host wire boundary. */
export const terminalReadRequestSchema = z.object({
  sessionId: z.string().min(1),
  terminalId: z.string().min(1),
  offset: z.number().int().nonnegative().optional(),
  count: z.number().int().positive().max(10_000).optional(),
})

/** Validate one raw-output cursor request at the host wire boundary. */
export const terminalReadOutputRequestSchema = z.object({
  sessionId: z.string().min(1),
  terminalId: z.string().min(1),
  cursor: z.number().int().nonnegative().optional(),
})

/** Validate one PTY viewport resize at the host wire boundary. */
export const terminalResizeRequestSchema = z.object({
  sessionId: z.string().min(1),
  terminalId: z.string().min(1),
  cols: z.number().int().min(1).max(1_000),
  rows: z.number().int().min(1).max(1_000),
})

/** Validate one allowed-process-signal request at the host wire boundary. */
export const terminalSignalRequestSchema = z.object({
  sessionId: z.string().min(1),
  terminalId: z.string().min(1),
  signal: z.enum(['SIGINT', 'SIGTERM', 'SIGKILL', 'SIGTSTP', 'SIGHUP']),
})

/** Validate one terminal-close request at the host wire boundary. */
export const terminalCloseRequestSchema = z.object({
  sessionId: z.string().min(1),
  terminalId: z.string().min(1),
})

/** Validate one owner terminal-list request at the host wire boundary. */
export const terminalListRequestSchema = z.object({
  sessionId: z.string().min(1),
})

const terminalStatusSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('running') }),
  z.object({ kind: z.literal('exited'), exitCode: z.number().int().nullable(), signal: z.string().nullable() }),
])

const terminalViewSchema = z.object({
  terminalId: z.string().min(1),
  name: z.string().optional(),
  type: z.string().min(1),
  pid: z.number().int().optional(),
  status: terminalStatusSchema,
})

/** Validate the open response at the browser wire boundary. */
export const terminalOpenValueSchema = terminalViewSchema.extend({
  motd: z.string(),
  initialOutput: z.string(),
  outputCursor: z.number().int().nonnegative(),
  outputTruncated: z.boolean(),
})
/** Validate one raw output response at the browser wire boundary. */
export const terminalReadOutputValueSchema = z.object({
  chunks: z.array(z.string()),
  cursor: z.number().int().nonnegative(),
  truncated: z.boolean(),
})
/** Validate one read response at the browser wire boundary. */
export const terminalReadValueSchema = z.object({
  text: z.string(),
  totalLines: z.number().int().nonnegative(),
  lineBegin: z.number().int().nonnegative(),
  lineEnd: z.number().int().nonnegative(),
  truncated: z.boolean(),
})
/** Validate the write acknowledgement at the browser wire boundary. */
export const terminalWriteValueSchema = z.object({ written: z.literal(true) })
/** Validate the resize acknowledgement at the browser wire boundary. */
export const terminalResizeValueSchema = z.object({ resized: z.literal(true) })
/** Validate the close acknowledgement at the browser wire boundary. */
export const terminalCloseValueSchema = z.object({ closed: z.boolean() })
/** Validate the list response at the browser wire boundary. */
export const terminalListValueSchema = z.array(terminalViewSchema)

/** Success value of the write operation. */
export interface WebTerminalWriteView {
  written: true
}

/** Success value of the close operation. */
export interface WebTerminalCloseView {
  closed: boolean
}

/** Session id parser type exported for client-side callbacks. */
export type WebTerminalSessionId = SessionId

/** Narrow an unbranded terminal id received from JSON after schema validation.
 * @param value - validated terminal id text.
 * @returns the same text branded for browser callbacks.
 */
export function webTerminalId(value: string): WebTerminalId {
  return value as WebTerminalId
}
