import { describe, expect, it, vi } from 'vitest'
import { McpOAuthCardController } from '../src/client/mcp-oauth-card-controller.ts'

function ok(servers: readonly object[]) {
  return Promise.resolve({ result: { ok: true, value: { servers } } })
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

describe('MCP OAuth card controller', () => {
  it('announces a newly discovered unauthorized server once', async () => {
    const oauth = vi.fn()
      .mockImplementationOnce(() => ok([{ serverName: 'remote', authorized: false, authorizationUrl: 'https://auth.example/one' }]))
      .mockImplementationOnce(() => ok([{ serverName: 'remote', authorized: false, authorizationUrl: 'https://auth.example/one' }]))
      .mockImplementationOnce(() => ok([
        { serverName: 'remote', authorized: false, authorizationUrl: 'https://auth.example/two' },
        { serverName: 'second', authorized: false },
        { serverName: 'authorized', authorized: true },
      ]))
    const notice = vi.fn()
    const controller = new McpOAuthCardController({ mcp: { oauth } } as never, notice)
    await vi.waitFor(() => { expect(oauth).toHaveBeenCalledOnce() })
    expect(notice).toHaveBeenCalledWith('remote')

    const face = controller.inject()
    face.refresh()
    await vi.waitFor(() => { expect(oauth).toHaveBeenCalledTimes(2) })
    expect(notice).toHaveBeenCalledOnce()

    face.refresh()
    await vi.waitFor(() => { expect(oauth).toHaveBeenCalledTimes(3) })
    expect(notice).toHaveBeenCalledTimes(2)
    expect(notice).toHaveBeenLastCalledWith('second')
    controller.dispose()
  })

  it('handles unavailable status and request errors', async () => {
    const unavailable = vi.fn(() => Promise.resolve({ result: { ok: false, error: { code: 'offline' } } }))
    const unavailableController = new McpOAuthCardController({ mcp: { oauth: unavailable } } as never)
    await vi.waitFor(() => { expect(unavailable).toHaveBeenCalledOnce() })
    expect(unavailableController.inject().hooks.mcpOAuthCard.getSnapshot()).toMatchObject({
      loading: false,
      unavailable: true,
      servers: [],
    })
    unavailableController.dispose()

    const failed = vi.fn(() => Promise.reject(new Error('offline')))
    const failedController = new McpOAuthCardController({ mcp: { oauth: failed } } as never)
    await vi.waitFor(() => { expect(failed).toHaveBeenCalledOnce() })
    expect(failedController.inject().hooks.mcpOAuthCard.getSnapshot()).toMatchObject({
      loading: false,
      unavailable: true,
      servers: [],
    })
    failedController.dispose()
  })

  it('ignores an older status response after a newer refresh wins', async () => {
    const first = deferred<ReturnType<typeof ok> extends Promise<infer Value> ? Value : never>()
    const oauth = vi.fn()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => ok([{ serverName: 'new', authorized: false }]))
    const controller = new McpOAuthCardController({ mcp: { oauth } } as never)
    const face = controller.inject()
    face.refresh()
    await vi.waitFor(() => { expect(oauth).toHaveBeenCalledTimes(2) })
    first.resolve({ result: { ok: true, value: { servers: [{ serverName: 'old', authorized: false }] } } })
    await vi.waitFor(() => { expect(face.hooks.mcpOAuthCard.getSnapshot().servers[0]?.serverName).toBe('new') })
    expect(face.hooks.mcpOAuthCard.getSnapshot().servers[0]?.serverName).toBe('new')
    controller.dispose()
  })

  it('ignores an older status error after a newer refresh wins', async () => {
    const first = deferred<ReturnType<typeof ok> extends Promise<infer Value> ? Value : never>()
    const oauth = vi.fn()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => ok([{ serverName: 'new', authorized: false }]))
    const controller = new McpOAuthCardController({ mcp: { oauth } } as never)
    const face = controller.inject()
    face.refresh()
    await vi.waitFor(() => { expect(oauth).toHaveBeenCalledTimes(2) })
    first.reject(new Error('stale'))
    await vi.waitFor(() => { expect(face.hooks.mcpOAuthCard.getSnapshot().servers[0]?.serverName).toBe('new') })
    controller.dispose()
  })

  it('completes a callback only when both values are present and refreshes', async () => {
    const oauth = vi.fn()
      .mockImplementationOnce(() => ok([{ serverName: 'remote', authorized: false }]))
      .mockImplementationOnce(() => ok([{ serverName: 'remote', authorized: true }]))
    const oauthComplete = vi.fn(() => Promise.resolve({ result: { ok: true, value: {} } }))
    const controller = new McpOAuthCardController({ mcp: { oauth, oauthComplete } } as never)
    await vi.waitFor(() => { expect(oauth).toHaveBeenCalledOnce() })
    const face = controller.inject()
    face.complete('remote', '', 'state')
    face.complete('remote', 'code', '')
    await Promise.resolve()
    expect(oauthComplete).not.toHaveBeenCalled()

    face.complete('remote', 'code', 'state')
    await vi.waitFor(() => { expect(oauthComplete).toHaveBeenCalledWith({ serverName: 'remote', code: 'code', state: 'state' }) })
    await vi.waitFor(() => { expect(oauth).toHaveBeenCalledTimes(2) })
    expect(face.hooks.mcpOAuthCard.getSnapshot().servers[0]?.authorized).toBe(true)
    controller.dispose()
  })

  it('re-arms a notification after the server no longer needs authorization', async () => {
    const oauth = vi.fn()
      .mockImplementationOnce(() => ok([{ serverName: 'remote', authorized: false, authorizationUrl: 'https://auth.example/start' }]))
      .mockImplementationOnce(() => ok([{ serverName: 'remote', authorized: true }]))
      .mockImplementationOnce(() => ok([{ serverName: 'remote', authorized: false, authorizationUrl: 'https://auth.example/start' }]))
    const notice = vi.fn()
    const controller = new McpOAuthCardController({ mcp: { oauth } } as never, notice)
    await vi.waitFor(() => { expect(oauth).toHaveBeenCalledOnce() })
    const face = controller.inject()
    face.refresh()
    await vi.waitFor(() => { expect(oauth).toHaveBeenCalledTimes(2) })
    face.refresh()
    await vi.waitFor(() => { expect(oauth).toHaveBeenCalledTimes(3) })
    expect(notice).toHaveBeenCalledTimes(2)
    controller.dispose()
  })

  it('polls status so a challenge discovered outside Settings reaches the shell', async () => {
    vi.useFakeTimers()
    try {
      const oauth = vi.fn()
        .mockImplementationOnce(() => ok([]))
        .mockImplementationOnce(() => ok([{ serverName: 'remote', authorized: false }]))
      const notice = vi.fn()
      const controller = new McpOAuthCardController({ mcp: { oauth } } as never, notice)
      await vi.runAllTicks()
      const stop = controller.startPolling()
      const duplicateStop = controller.startPolling()
      duplicateStop()
      const restart = controller.startPolling()
      await vi.advanceTimersByTimeAsync(2500)
      expect(oauth).toHaveBeenCalledTimes(2)
      expect(notice).toHaveBeenCalledWith('remote')
      stop()
      restart()
      controller.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not reschedule a poll after stopping an in-flight request', async () => {
    vi.useFakeTimers()
    try {
      const pending = deferred<ReturnType<typeof ok> extends Promise<infer Value> ? Value : never>()
      const oauth = vi.fn()
        .mockImplementationOnce(() => ok([]))
        .mockImplementationOnce(() => pending.promise)
      const controller = new McpOAuthCardController({ mcp: { oauth } } as never)
      await vi.runAllTicks()
      const stop = controller.startPolling()
      await vi.advanceTimersByTimeAsync(2500)
      stop()
      pending.resolve({ result: { ok: true, value: { servers: [] } } })
      await vi.runAllTicks()
      expect(vi.getTimerCount()).toBe(0)
      controller.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('ignores a timer callback that races with polling shutdown', async () => {
    vi.useFakeTimers()
    const clearTimeout = vi.spyOn(globalThis, 'clearTimeout').mockImplementation(() => {})
    try {
      const oauth = vi.fn(() => ok([]))
      const controller = new McpOAuthCardController({ mcp: { oauth } } as never)
      await vi.runAllTicks()
      const stop = controller.startPolling()
      stop()
      await vi.advanceTimersByTimeAsync(2500)
      expect(oauth).toHaveBeenCalledOnce()
      controller.dispose()
    } finally {
      clearTimeout.mockRestore()
      vi.useRealTimers()
    }
  })
})
