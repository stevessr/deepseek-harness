import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import AgentRegistry, { Inbox } from '@deepseek-ai/dsh-agent'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import type { ConnectionRpcHandler, HostConnectionHandle } from '@deepseek-ai/dsh-client-connection'
import TerminalSessionService from '@deepseek-ai/dsh-terminal'
import type {
  TerminalBackend,
  TerminalBackendSession,
  TerminalSendOperation,
  TerminalSendRequest,
  TerminalSessionStatus,
  TerminalSignal,
} from '@deepseek-ai/dsh-terminal'
import { apply, inject } from '../src/index.ts'
import { webTerminalId } from '../src/protocol.ts'
import type { WebTerminalId } from '../src/protocol.ts'

const disposers = new WeakMap<Agent, () => Promise<void>>()

function owner(ctx: Context, rawId = 'terminal-web-owner', subagent = false): Agent {
  const id = SessionId(rawId)
  const fiber = ctx.plugin(() => {})
  const session = Session.create(id, [], {
    version: 0,
    id,
    createdAt: 0,
    ...subagent ? { origin: 'subagent' as const } : {},
  })
  const value: Agent = {
    id,
    options: {},
    session,
    inbox: new Inbox(session, { inserted: () => {}, discarded: () => {}, claimed: () => {} }),
    status: 'idle',
    ctx: fiber.ctx,
    send: () => {},
    followup: () => {},
    steer: () => ({ outcome: Promise.resolve({ status: 'rejected' as const }) }),
    inject: () => {},
    cancel() {},
    runMaintenance: task => task(new AbortController().signal),
    whenIdle: () => Promise.resolve(),
  }
  disposers.set(value, async () => { await fiber.dispose() })
  return value
}

class StubSession implements TerminalBackendSession {
  readonly motd = 'dsh> '
  pid?: number
  readonly writes: string[] = []
  readonly signals: TerminalSignal[] = []
  readonly resizes: Array<[number, number]> = []
  statusValue: TerminalSessionStatus = { kind: 'running' }
  writeError: unknown

  constructor() {
    this.pid = 123
  }

  startSend(_request: TerminalSendRequest): TerminalSendOperation {
    return {
      done: Promise.resolve({
        viewport: this.motd,
        waitReason: 'stdin_read',
        sessionStatus: this.statusValue,
        truncated: false,
      }),
      readOutput: () => ({ delta: '', truncated: false }),
      cancel: () => false,
    }
  }

  async write(data: string): Promise<void> {
    if (this.writeError !== undefined) throw this.writeError
    this.writes.push(data)
  }

  read() {
    return { text: this.writes.join(''), totalLines: this.writes.length, lineBegin: 0, lineEnd: this.writes.length, truncated: false }
  }

  readOutput() {
    return { chunks: [], cursor: 0, truncated: false }
  }

  resize(size: { cols: number; rows: number }): Promise<void> {
    this.resizes.push([size.cols, size.rows])
    return Promise.resolve()
  }

  async signal(signal: TerminalSignal) {
    this.signals.push(signal)
    return { delivered: true as const, targetPgid: 123 }
  }

  status(): TerminalSessionStatus {
    return this.statusValue
  }

  async close(): Promise<void> {
    this.statusValue = { kind: 'exited', exitCode: 0, signal: null }
  }
}

async function bench(withPreset = true, withTerminal = true, subagent = false): Promise<{
  ctx: Context
  handler: ConnectionRpcHandler
  session: StubSession
  agent: Agent
  dispose: () => Promise<void>
}> {
  const ctx = new Context()
  await ctx.plugin(AgentRegistry)
  const session = new StubSession()
  if (withTerminal) {
    await ctx.plugin(TerminalSessionService)
    const backend: TerminalBackend = { type: 'shell', spawn: async () => session }
    ctx.terminals.registerBackend(backend)
  }
  const agent = owner(ctx, 'terminal-web-owner', subagent)
  ctx.agents.register(agent)

  let handler: ConnectionRpcHandler | undefined
  let registered = false
  const connection: HostConnectionHandle = {
    rpc: {
      handle(channel, next, options) {
        expect(channel).toBe('/terminal')
        expect(options.authority).toBe('loopback')
        handler = next
        registered = true
        return () => {
          registered = false
          return Promise.resolve()
        }
      },
      intercept: () => { throw new Error('unexpected interceptor') },
    },
  }
  ctx.provide('connection', connection)
  ctx.provide('agentPresets', { serviceFor: () => withPreset ? ctx.terminals : undefined })
  const fiber = ctx.plugin({ inject: [...inject], apply })
  await fiber.await()
  if (!handler || !registered) throw new Error('terminal RPC handler was not registered')
  return { ctx, handler, session, agent, dispose: async () => { await fiber.dispose(); await disposers.get(agent)?.() } }
}

describe('terminal-web loopback bridge', () => {
  it('registers a loopback handler and serves the complete PTY lifecycle', async () => {
    const { handler, session, agent, dispose } = await bench()
    const sessionId = agent.id
    const open = await handler('open', { sessionId, type: 'shell', name: 'browser', cwd: '/workspace' }, new AbortController().signal)
    expect(open).toMatchObject({ ok: true, value: { type: 'shell', name: 'browser', motd: 'dsh> ' } })
    const terminalId = (open as { ok: true; value: { terminalId: WebTerminalId } }).value.terminalId
    expect(webTerminalId(String(terminalId))).toBe(terminalId)

    const write = await handler('write', { sessionId, terminalId, data: 'echo hi\r' }, new AbortController().signal)
    expect(write).toEqual({ ok: true, value: { written: true } })
    expect(session.writes).toEqual(['echo hi\r'])
    expect(await handler('resize', { sessionId, terminalId, cols: 100, rows: 30 }, new AbortController().signal)).toEqual({ ok: true, value: { resized: true } })
    expect(session.resizes).toEqual([[100, 30]])
    expect(await handler('readOutput', { sessionId, terminalId, cursor: 0 }, new AbortController().signal)).toMatchObject({ ok: true, value: { chunks: [], cursor: 0, truncated: false } })
    expect(await handler('readOutput', { sessionId, terminalId }, new AbortController().signal)).toMatchObject({ ok: true, value: { chunks: [], cursor: 0, truncated: false } })
    expect(await handler('read', { sessionId, terminalId, offset: 0, count: 10 }, new AbortController().signal)).toMatchObject({ ok: true, value: { text: 'echo hi\r' } })
    expect(await handler('read', { sessionId, terminalId }, new AbortController().signal)).toMatchObject({ ok: true, value: { text: 'echo hi\r' } })
    expect(await handler('signal', { sessionId, terminalId, signal: 'SIGINT' }, new AbortController().signal)).toMatchObject({ ok: true, value: { delivered: true } })
    session.statusValue = { kind: 'exited', exitCode: 0, signal: null }
    delete session.pid
    expect(await handler('list', { sessionId }, new AbortController().signal)).toMatchObject({ ok: true, value: [{ terminalId, status: { kind: 'exited' } }] })
    expect(await handler('close', { sessionId, terminalId }, new AbortController().signal)).toEqual({ ok: true, value: { closed: true } })
    await dispose()
  })

  it('reports disabled terminal support when no scoped or global service exists', async () => {
    const { handler, agent, dispose } = await bench(false, false)
    const signal = new AbortController().signal
    const payload = { sessionId: agent.id, terminalId: 'missing', data: 'x' }
    expect((await handler('open', { sessionId: agent.id }, signal)).ok).toBe(false)
    expect((await handler('write', payload, signal)).ok).toBe(false)
    expect((await handler('resize', { sessionId: agent.id, terminalId: 'missing', cols: 80, rows: 24 }, signal)).ok).toBe(false)
    expect((await handler('readOutput', { sessionId: agent.id, terminalId: 'missing' }, signal)).ok).toBe(false)
    expect((await handler('read', { sessionId: agent.id, terminalId: 'missing' }, signal)).ok).toBe(false)
    expect((await handler('signal', { sessionId: agent.id, terminalId: 'missing', signal: 'SIGINT' }, signal)).ok).toBe(false)
    expect((await handler('close', { sessionId: agent.id, terminalId: 'missing' }, signal)).ok).toBe(false)
    expect((await handler('list', { sessionId: agent.id }, signal)).ok).toBe(false)
    await dispose()
  })

  it('rejects malformed, foreign-owner, and unknown-terminal requests', async () => {
    const { handler, session, agent, dispose } = await bench()
    const signal = new AbortController().signal
    expect((await handler('open', { sessionId: '' }, signal)).ok).toBe(false)
    expect((await handler('open', { sessionId: 'missing', type: 'shell' }, signal)).ok).toBe(false)
    const open = await handler('open', { sessionId: agent.id }, signal)
    const terminalId = (open as { ok: true; value: { terminalId: WebTerminalId } }).value.terminalId
    expect((await handler('write', { sessionId: agent.id, terminalId }, signal)).ok).toBe(false)
    expect((await handler('readOutput', { sessionId: agent.id, terminalId, cursor: -1 }, signal)).ok).toBe(false)
    expect((await handler('resize', { sessionId: agent.id, terminalId, cols: 0, rows: 24 }, signal)).ok).toBe(false)
    expect((await handler('read', { sessionId: agent.id }, signal)).ok).toBe(false)
    expect((await handler('signal', { sessionId: agent.id, terminalId, signal: 'BAD' }, signal)).ok).toBe(false)
    expect((await handler('close', { sessionId: agent.id }, signal)).ok).toBe(false)
    expect((await handler('list', {}, signal)).ok).toBe(false)
    expect((await handler('write', { sessionId: 'missing', terminalId, data: 'x' }, signal)).ok).toBe(false)
    expect((await handler('resize', { sessionId: 'missing', terminalId, cols: 80, rows: 24 }, signal)).ok).toBe(false)
    expect((await handler('readOutput', { sessionId: 'missing', terminalId }, signal)).ok).toBe(false)
    expect((await handler('read', { sessionId: 'missing', terminalId }, signal)).ok).toBe(false)
    expect((await handler('signal', { sessionId: 'missing', terminalId, signal: 'SIGINT' }, signal)).ok).toBe(false)
    expect((await handler('close', { sessionId: 'missing', terminalId }, signal)).ok).toBe(false)
    expect((await handler('list', { sessionId: 'missing' }, signal)).ok).toBe(false)
    expect((await handler('read', { sessionId: agent.id, terminalId: 'missing', count: 1 }, signal)).ok).toBe(false)
    session.writeError = new Error('backend write failed')
    expect(await handler('write', { sessionId: agent.id, terminalId, data: 'x' }, signal)).toMatchObject({ ok: false, error: { message: 'backend write failed' } })
    session.writeError = 'raw backend failure'
    expect(await handler('write', { sessionId: agent.id, terminalId, data: 'x' }, signal)).toMatchObject({ ok: false, error: { message: 'raw backend failure' } })
    expect((await handler('unknown', {}, signal)).ok).toBe(false)
    await dispose()
    const subagent = await bench(true, true, true)
    expect((await subagent.handler('open', { sessionId: subagent.agent.id }, signal)).ok).toBe(false)
    await subagent.dispose()

    const fallback = await bench(false)
    expect((await fallback.handler('open', { sessionId: fallback.agent.id }, signal)).ok).toBe(true)
    await fallback.dispose()
  })
})
