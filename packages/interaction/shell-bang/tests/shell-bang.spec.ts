import { EventEmitter } from 'node:events'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { describe, expect, it, vi } from 'vitest'
import type { CommandDefinition, CommandInvocation } from '@deepseek-ai/dsh-commands'
import type { ShellCompletionCandidate, ShellRunResult } from '@deepseek-ai/dsh-shell'
import { apply } from '../src/index.ts'

interface Route {
  handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>
}

function setup() {
  let route: Route | undefined
  let cleanup: (() => void) | undefined
  const complete = vi.fn(async (_request: unknown): Promise<readonly ShellCompletionCandidate[]> => [{ name: 'checkout' }])
  const routeDisposer = vi.fn()
  const session = { header: { cwd: '/workspace' } }
  const sessions = { get: vi.fn((id: string) => id === 'session-1' ? session : undefined) }
  const ctx = {
    shell: { complete },
    get: vi.fn((name: string) => name === 'sessions' ? sessions : undefined),
    on: vi.fn(),
    commands: { register: vi.fn() },
    inject: vi.fn((_deps: readonly string[], callback: (value: unknown) => void) => {
      callback({
        effect: (effect: () => (() => void)) => {
          cleanup = effect()
          return routeDisposer
        },
        webServer: {
          register: vi.fn((value: Route) => {
            route = value
            return routeDisposer
          }),
        },
      })
    }),
  }
  apply(ctx as never)
  if (route === undefined || cleanup === undefined) throw new Error('completion route was not registered')
  return { complete, route, cleanup, routeDisposer }
}

function request(url: string): IncomingMessage {
  const req = new EventEmitter()
  Object.assign(req, { url, aborted: false })
  return req as unknown as IncomingMessage
}

function response() {
  return {
    writeHead: vi.fn(),
    end: vi.fn(),
  } as unknown as ServerResponse & { writeHead: ReturnType<typeof vi.fn>; end: ReturnType<typeof vi.fn> }
}

function success(): ShellRunResult {
  return {
    exitCode: 0,
    signal: null,
    timedOut: false,
    aborted: false,
    timeoutMs: 1_000,
    stdout: { text: 'ok', truncated: false },
    stderr: { text: '', truncated: false },
  }
}

describe('shell-bang completion route', () => {
  it('uses the live session cwd and ignores a client-supplied cwd', async () => {
    const { complete, route } = setup()
    const res = response()
    await route.handler(request(`/?sessionId=session-1&query=${'x'.repeat(1_001)}&cwd=%2Fattacker&shell=fish`), res)

    const completionRequest = complete.mock.calls[0]?.[0] as {
      query: string
      cwd: string
      executionId: string
      signal: AbortSignal
    }
    expect(completionRequest).toMatchObject({ query: 'x'.repeat(1_000), cwd: '/workspace', executionId: 'fish' })
    expect(completionRequest.signal).toBeInstanceOf(AbortSignal)
    expect(res.writeHead).toHaveBeenCalledWith(200, { 'content-type': 'application/json; charset=utf-8' })
    expect(JSON.parse(String(res.end.mock.calls[0]?.[0]))).toEqual({ candidates: [{ name: 'checkout' }] })
  })

  it('fails closed without a live session', async () => {
    const { complete, route } = setup()
    const res = response()
    await route.handler(request('/?query=git%20c&sessionId=missing&cwd=%2Fattacker&shell=missing'), res)

    expect(complete).not.toHaveBeenCalled()
    expect(JSON.parse(String(res.end.mock.calls[0]?.[0]))).toEqual({ candidates: [] })
  })

  it('converts provider failures into an empty menu', async () => {
    const { complete, route } = setup()
    complete.mockRejectedValueOnce(new Error('missing shell'))
    const res = response()
    await route.handler(request('/?query=git%20c&sessionId=session-1&shell=missing'), res)

    expect(complete).toHaveBeenCalledOnce()
    expect(JSON.parse(String(res.end.mock.calls[0]?.[0]))).toEqual({ candidates: [] })
  })

  it('aborts provider completion when the request is disconnected', async () => {
    const { complete, route } = setup()
    let resolveCompletion!: (rows: readonly ShellCompletionCandidate[]) => void
    let signal!: AbortSignal
    complete.mockImplementationOnce(async (request: unknown) => {
      signal = (request as { signal: AbortSignal }).signal
      return new Promise((resolve) => { resolveCompletion = resolve })
    })
    const req = request('/?sessionId=session-1&query=git')
    const pending = route.handler(req, response())
    await vi.waitFor(() => { expect(signal).toBeInstanceOf(AbortSignal) })

    req.emit('aborted')
    expect(signal.aborted).toBe(true)
    resolveCompletion([])
    await pending
  })

  it('caps provider candidates and serialized candidate fields', async () => {
    const { complete, route } = setup()
    complete.mockResolvedValueOnce([
      { name: 'too-long', description: 'x'.repeat(4_097) },
      ...Array.from({ length: 600 }, (_, index) => ({ name: `command-${index}` })),
    ])
    const res = response()
    await route.handler(request('/?sessionId=session-1&query=git'), res)

    const body = JSON.parse(String(res.end.mock.calls[0]?.[0])) as { candidates: ShellCompletionCandidate[] }
    expect(body.candidates).toHaveLength(500)
    expect(body.candidates.at(-1)?.name).toBe('command-499')
    expect(Buffer.byteLength(String(res.end.mock.calls[0]?.[0]), 'utf8')).toBeLessThanOrEqual(1_024 * 1_024)
  })

  it('disposes the web registration with the plugin effect', () => {
    const { cleanup, routeDisposer } = setup()
    cleanup()
    expect(routeDisposer).toHaveBeenCalledOnce()
  })
})

describe('shell-bang execution records', () => {
  it('logs the resolved profile and displays it in the durable output', async () => {
    const shellProfile = { id: 'fish', path: 'fish', syntax: 'fish' as const }
    const append = vi.fn()
    const on = vi.fn()
    const ctx = {
      shell: {
        defaultExecution: shellProfile,
        resolve: vi.fn(() => ({ command: 'echo ok', execution: shellProfile, workdir: '/workspace', timeoutMs: 1_000 })),
        run: vi.fn(async () => success()),
      },
      on,
      commands: { register: vi.fn() },
      inject: vi.fn(),
    }
    apply(ctx as never)
    const preStep = on.mock.calls[0]?.[1] as (value: unknown, next: () => Promise<unknown>) => Promise<unknown>
    const message = { id: 'message-1', source: { kind: 'user' }, content: [{ type: 'text', text: '!echo ok' }] }
    const agent = { session: { header: { cwd: '/workspace' }, append } }
    const next = vi.fn(async () => ({ kind: 'enter', messages: [message] }))

    await expect(preStep({ agent, signal: new AbortController().signal }, next)).resolves.toEqual({ kind: 'reject' })
    expect(append).toHaveBeenNthCalledWith(1, 'command/run', expect.objectContaining({ shellProfile }))
    expect(append).toHaveBeenNthCalledWith(2, 'command/done', expect.objectContaining({ text: '$ [fish] echo ok\nok' }))
  })

  it('records the same selected profile for the /shell command surface', async () => {
    const shellProfile = { id: 'zsh', path: 'zsh', syntax: 'zsh' as const }
    const resolve = vi.fn((request: { command: string; executionId?: string; workdir?: string; signal: AbortSignal }) => ({
      ...request,
      execution: shellProfile,
      timeoutMs: 1_000,
    }))
    const register = vi.fn()
    const ctx = {
      shell: { defaultExecution: shellProfile, resolve, run: vi.fn(async () => success()) },
      on: vi.fn(),
      commands: { register },
      inject: vi.fn(),
    }
    apply(ctx as never)
    const definition = register.mock.calls[0]?.[0] as CommandDefinition
    const signal = new AbortController().signal
    const agent = { session: { header: { cwd: '/workspace' } } } as unknown as CommandInvocation['agent']
    const context: CommandInvocation = { commandId: 'command-1' as never, agent, rawInput: ' echo ok', attachments: [], signal }
    const metadata = definition.runMetadata?.(context)

    expect(metadata).toEqual({ shellProfile })
    if (metadata === undefined) throw new Error('shell profile metadata was not resolved')
    await expect(definition.handler({ ...context, runMetadata: metadata })).resolves.toMatchObject({ kind: 'success' })
    expect(resolve).toHaveBeenLastCalledWith(expect.objectContaining({ command: 'echo ok', executionId: 'zsh' }))
  })

  it('keeps the profile when the selected process fails before returning a result', async () => {
    const shellProfile = { id: 'dash', path: 'dash', syntax: 'dash' as const }
    const append = vi.fn()
    const on = vi.fn()
    const ctx = {
      shell: {
        defaultExecution: shellProfile,
        resolve: vi.fn(() => ({ command: 'echo ok', execution: shellProfile, workdir: '/workspace', timeoutMs: 1_000 })),
        run: vi.fn(async () => { throw new Error('spawn failed') }),
      },
      on,
      commands: { register: vi.fn() },
      inject: vi.fn(),
    }
    apply(ctx as never)
    const preStep = on.mock.calls[0]?.[1] as (value: unknown, next: () => Promise<unknown>) => Promise<unknown>
    const message = { id: 'message-2', source: { kind: 'user' }, content: [{ type: 'text', text: '!echo ok' }] }
    const agent = { session: { header: { cwd: '/workspace' }, append } }
    const next = vi.fn(async () => ({ kind: 'enter', messages: [message] }))

    await expect(preStep({ agent, signal: new AbortController().signal }, next)).resolves.toMatchObject({ kind: 'enter' })
    expect(append).toHaveBeenNthCalledWith(1, 'command/run', expect.objectContaining({ shellProfile }))
    expect(append).toHaveBeenNthCalledWith(2, 'command/done', expect.objectContaining({ text: '$ [dash] echo ok\n[shell error: spawn failed]' }))
  })
})
