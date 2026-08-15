import { describe, expect, it, vi } from 'vitest'
import type { ClientConnectionRpc } from '@deepseek-ai/dsh-client-connection/client'
import { createTerminalController } from '../src/client/controller.ts'
import { createTerminalStore } from '../src/client/store.ts'

const SESSION = 'session'
const TERMINAL = 'pty-1'

function result(value: unknown) {
  return { ok: true as const, value }
}

function error(message: string) {
  return { ok: false as const, error: { code: 'internal' as const, message, details: {} } }
}

describe('terminal UI controller', () => {
  it('opens, reads raw output, writes, resizes, and closes through generic RPC', async () => {
    const store = createTerminalStore().create()
    const call = vi.fn(async (_channel: string, endpoint: string, _payload: unknown, _signal?: AbortSignal) => {
      switch (endpoint) {
        case 'open': return result({ terminalId: TERMINAL, type: 'shell', status: { kind: 'running' }, motd: 'dsh> ', initialOutput: 'initial', outputCursor: 1, outputTruncated: false })
        case 'readOutput': return result({ chunks: ['output'], cursor: 2, truncated: false })
        case 'write': return result({ written: true })
        case 'resize': return result({ resized: true })
        case 'close': return result({ closed: true })
        default: return error('unknown endpoint')
      }
    })
    const rpc: ClientConnectionRpc = { call }
    const controller = createTerminalController(rpc, store.actions)

    controller.openTerminal(SESSION)
    await vi.waitFor(() => { expect(store.getSnapshot().status).toBe('open') })
    expect(store.getSnapshot().terminalId).toBe(TERMINAL)
    const output = await controller.readTerminal(SESSION, TERMINAL, 1)
    expect(output.chunks).toEqual(['output'])
    expect(store.getSnapshot().outputCursor).toBe(2)
    await controller.writeTerminal(SESSION, TERMINAL, 'pwd\r')
    await controller.resizeTerminal(SESSION, TERMINAL, 100, 30)
    await controller.closeTerminal(SESSION, TERMINAL)
    expect(store.getSnapshot().status).toBe('closed')
    expect(call).toHaveBeenCalledWith('/terminal', 'write', { sessionId: SESSION, terminalId: TERMINAL, data: 'pwd\r' })
    expect(call).toHaveBeenCalledWith('/terminal', 'resize', { sessionId: SESSION, terminalId: TERMINAL, cols: 100, rows: 30 })
  })

  it('cancels an in-flight open before a terminal id exists', async () => {
    const store = createTerminalStore().create()
    let resolveOpen!: (value: ReturnType<typeof result>) => void
    let openSignal: AbortSignal | undefined
    const rpc: ClientConnectionRpc = {
      call: vi.fn(async (_channel: string, endpoint: string, _payload: unknown, signal?: AbortSignal) => {
        if (endpoint === 'open') {
          openSignal = signal
          return await new Promise<ReturnType<typeof result>>((resolve) => { resolveOpen = resolve })
        }
        return result({ closed: true })
      }),
    }
    const controller = createTerminalController(rpc, store.actions)
    controller.openTerminal(SESSION)
    await controller.closeTerminal(SESSION)
    expect(openSignal?.aborted).toBe(true)
    expect(store.getSnapshot().status).toBe('closed')
    resolveOpen(result({ terminalId: TERMINAL, type: 'shell', status: { kind: 'running' }, motd: '', initialOutput: '', outputCursor: 0, outputTruncated: false }))
    await Promise.resolve()
    expect(store.getSnapshot().status).toBe('closed')
  })

  it('ignores a rejected open after cancellation', async () => {
    const store = createTerminalStore().create()
    let rejectOpen!: (reason: unknown) => void
    const rpc: ClientConnectionRpc = {
      call: vi.fn(async (_channel, endpoint) => {
        if (endpoint === 'open') return await new Promise<never>((_resolve, reject) => { rejectOpen = reject })
        return result({ closed: true })
      }),
    }
    const controller = createTerminalController(rpc, store.actions)
    controller.openTerminal(SESSION)
    await controller.closeTerminal(SESSION)
    rejectOpen(new Error('aborted open'))
    await Promise.resolve()
    expect(store.getSnapshot().status).toBe('closed')
    expect(store.getSnapshot().error).toBeUndefined()
  })

  it('publishes an RPC error through the shared store', async () => {
    const store = createTerminalStore().create()
    const rpc: ClientConnectionRpc = { call: vi.fn(async () => error('bridge unavailable')) }
    const controller = createTerminalController(rpc, store.actions)
    controller.openTerminal(SESSION)
    await vi.waitFor(() => { expect(store.getSnapshot().status).toBe('error') })
    expect(store.getSnapshot().error).toBe('bridge unavailable')

    const rawStore = createTerminalStore().create()
    const rawRpc: ClientConnectionRpc = { call: vi.fn(async () => { throw 'raw bridge failure' }) }
    createTerminalController(rawRpc, rawStore.actions).openTerminal(SESSION)
    await vi.waitFor(() => { expect(rawStore.getSnapshot().error).toBe('raw bridge failure') })
  })
})
