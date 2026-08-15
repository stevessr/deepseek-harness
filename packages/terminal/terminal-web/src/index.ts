/** Loopback RPC bridge that exposes an owner-scoped PTY to the browser UI. */

import type { Context } from '@deepseek-ai/cordis'
import type { RpcResult } from '@deepseek-ai/dsh-host-apiproxy/api'
import type {} from '@deepseek-ai/dsh-agent-presets'
import type {} from '@deepseek-ai/dsh-client-connection'
import { SessionId } from '@deepseek-ai/dsh-session'
import { TerminalError, TerminalSessionId } from '@deepseek-ai/dsh-terminal'
import type { TerminalSessionService, TerminalSessionSnapshot } from '@deepseek-ai/dsh-terminal'
import type { Agent } from '@deepseek-ai/dsh-agent'
import {
  terminalCloseRequestSchema,
  terminalListRequestSchema,
  terminalOpenRequestSchema,
  terminalReadOutputRequestSchema,
  terminalReadRequestSchema,
  terminalResizeRequestSchema,
  terminalSignalRequestSchema,
  terminalWriteRequestSchema,
  type WebTerminalCloseView,
  type WebTerminalOpenView,
  type WebTerminalReadOutputView,
  type WebTerminalReadView,
  type WebTerminalResizeView,
  type WebTerminalStatus,
  type WebTerminalView,
  type WebTerminalWriteView,
} from './protocol.ts'

/** Stable Cordis plugin name. */
export const name = 'terminal-web'
/** The bridge is loopback-only and resolves exact live Agents on each request. */
export const inject = ['connection', 'agents', 'agentPresets']

const CHANNEL = '/terminal'

function failure(message: string): RpcResult<never> {
  return { ok: false, error: { code: 'internal', message, details: {} } }
}

function projectStatus(status: TerminalSessionSnapshot['status']): WebTerminalStatus {
  if (status.kind === 'running') return status
  return { kind: 'exited', exitCode: status.exitCode, signal: status.signal }
}

function projectSnapshot(snapshot: TerminalSessionSnapshot): WebTerminalView {
  return {
    terminalId: String(snapshot.sessionId) as WebTerminalView['terminalId'],
    ...snapshot.name === undefined ? {} : { name: snapshot.name },
    type: snapshot.type,
    ...snapshot.pid === undefined ? {} : { pid: snapshot.pid },
    status: projectStatus(snapshot.status),
  }
}

function projectOpen(
  snapshot: TerminalSessionSnapshot & { motd: string },
  initialOutput: string,
  outputCursor: number,
  outputTruncated: boolean,
): WebTerminalOpenView {
  return { ...projectSnapshot(snapshot), motd: snapshot.motd, initialOutput, outputCursor, outputTruncated }
}

function serviceFor(ctx: Context, agent: Agent): TerminalSessionService | undefined {
  return ctx.get('agentPresets')?.serviceFor(agent, 'terminals') ?? ctx.get('terminals')
}

function resolveOwner(ctx: Context, sessionId: string): Agent | RpcResult<never> {
  const agent = ctx.agents.get(SessionId(sessionId))
  if (agent === undefined) return failure(`session "${sessionId}" is not live; open a session before starting a terminal`)
  if (agent.session.header.origin === 'subagent') return failure(`session "${sessionId}" is owned by subagent routing`)
  return agent
}

function terminalService(ctx: Context, agent: Agent): TerminalSessionService | RpcResult<never> {
  const service = serviceFor(ctx, agent)
  return service ?? failure('interactive terminal support is not enabled for this agent preset')
}

function operationFailure(error: unknown): RpcResult<never> {
  if (error instanceof TerminalError) return failure(error.message)
  return failure(error instanceof Error ? error.message : String(error))
}

/**
 * Register the loopback-only terminal RPC channel. The wire payloads are
 * validated before they reach the terminal service, which remains the owner
 * and authorization authority for every operation.
 * @param ctx - host context carrying the connection and agent registries.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.connection.rpc.handle(CHANNEL, async (endpoint, payload, signal) => {
    try {
      switch (endpoint) {
        case 'open': {
          const parsed = terminalOpenRequestSchema.safeParse(payload)
          if (!parsed.success) return failure(`invalid terminal.open payload: ${parsed.error.message}`)
          const owner = resolveOwner(ctx, parsed.data.sessionId)
          if ('ok' in owner) return owner
          const service = terminalService(ctx, owner)
          if ('ok' in service) return service
          const snapshot = await service.spawn(owner, {
            type: parsed.data.type ?? 'shell',
            ...parsed.data.name === undefined ? {} : { name: parsed.data.name },
            ...parsed.data.cwd === undefined ? {} : { cwd: parsed.data.cwd },
          }, signal)
          const initial = service.readOutput(owner, snapshot.sessionId, { cursor: 0 })
          return { ok: true, value: projectOpen(snapshot, initial.chunks.join(''), initial.cursor, initial.truncated) } satisfies RpcResult<WebTerminalOpenView>
        }
        case 'write': {
          const parsed = terminalWriteRequestSchema.safeParse(payload)
          if (!parsed.success) return failure(`invalid terminal.write payload: ${parsed.error.message}`)
          const owner = resolveOwner(ctx, parsed.data.sessionId)
          if ('ok' in owner) return owner
          const service = terminalService(ctx, owner)
          if ('ok' in service) return service
          await service.write(owner, TerminalSessionId(parsed.data.terminalId), parsed.data.data)
          return { ok: true, value: { written: true } satisfies WebTerminalWriteView }
        }
        case 'resize': {
          const parsed = terminalResizeRequestSchema.safeParse(payload)
          if (!parsed.success) return failure(`invalid terminal.resize payload: ${parsed.error.message}`)
          const owner = resolveOwner(ctx, parsed.data.sessionId)
          if ('ok' in owner) return owner
          const service = terminalService(ctx, owner)
          if ('ok' in service) return service
          await service.resize(owner, TerminalSessionId(parsed.data.terminalId), { cols: parsed.data.cols, rows: parsed.data.rows })
          return { ok: true, value: { resized: true } satisfies WebTerminalResizeView }
        }
        case 'read': {
          const parsed = terminalReadRequestSchema.safeParse(payload)
          if (!parsed.success) return failure(`invalid terminal.read payload: ${parsed.error.message}`)
          const owner = resolveOwner(ctx, parsed.data.sessionId)
          if ('ok' in owner) return owner
          const service = terminalService(ctx, owner)
          if ('ok' in service) return service
          const value = service.read(owner, TerminalSessionId(parsed.data.terminalId), {
            ...parsed.data.offset === undefined ? {} : { offset: parsed.data.offset },
            ...parsed.data.count === undefined ? {} : { count: parsed.data.count },
          })
          return { ok: true, value: value satisfies WebTerminalReadView }
        }
        case 'readOutput': {
          const parsed = terminalReadOutputRequestSchema.safeParse(payload)
          if (!parsed.success) return failure(`invalid terminal.readOutput payload: ${parsed.error.message}`)
          const owner = resolveOwner(ctx, parsed.data.sessionId)
          if ('ok' in owner) return owner
          const service = terminalService(ctx, owner)
          if ('ok' in service) return service
          const value = service.readOutput(owner, TerminalSessionId(parsed.data.terminalId), {
            ...parsed.data.cursor === undefined ? {} : { cursor: parsed.data.cursor },
          })
          return { ok: true, value: value satisfies WebTerminalReadOutputView }
        }
        case 'signal': {
          const parsed = terminalSignalRequestSchema.safeParse(payload)
          if (!parsed.success) return failure(`invalid terminal.signal payload: ${parsed.error.message}`)
          const owner = resolveOwner(ctx, parsed.data.sessionId)
          if ('ok' in owner) return owner
          const service = terminalService(ctx, owner)
          if ('ok' in service) return service
          const value = await service.signal(owner, TerminalSessionId(parsed.data.terminalId), parsed.data.signal)
          return { ok: true, value }
        }
        case 'close': {
          const parsed = terminalCloseRequestSchema.safeParse(payload)
          if (!parsed.success) return failure(`invalid terminal.close payload: ${parsed.error.message}`)
          const owner = resolveOwner(ctx, parsed.data.sessionId)
          if ('ok' in owner) return owner
          const service = terminalService(ctx, owner)
          if ('ok' in service) return service
          const closed = await service.kill(owner, TerminalSessionId(parsed.data.terminalId), 'browser terminal closed')
          return { ok: true, value: { closed } satisfies WebTerminalCloseView }
        }
        case 'list': {
          const parsed = terminalListRequestSchema.safeParse(payload)
          if (!parsed.success) return failure(`invalid terminal.list payload: ${parsed.error.message}`)
          const owner = resolveOwner(ctx, parsed.data.sessionId)
          if ('ok' in owner) return owner
          const service = terminalService(ctx, owner)
          if ('ok' in service) return service
          return { ok: true, value: service.list(owner).map(projectSnapshot) }
        }
        default:
          return failure(`unknown terminal RPC endpoint "${endpoint}"`)
      }
    } catch (error: unknown) {
      return operationFailure(error)
    }
  }, { authority: 'loopback' }), 'terminal-web: loopback RPC')
}

export { webTerminalId } from './protocol.ts'
export type {
  WebTerminalCloseView,
  WebTerminalId,
  WebTerminalOpenView,
  WebTerminalReadOutputView,
  WebTerminalReadView,
  WebTerminalResizeView,
  WebTerminalStatus,
  WebTerminalView,
  WebTerminalWriteView,
} from './protocol.ts'
