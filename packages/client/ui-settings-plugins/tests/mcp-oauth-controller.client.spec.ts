import { describe, expect, it, vi } from 'vitest'
import { McpOAuthCardController } from '../src/client/mcp-oauth-card-controller.ts'

function server(overrides: Record<string, unknown> = {}) {
  return { serverName: 'remote', oauth: true, connected: false, authorized: false, tools: [], ...overrides }
}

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
  it('defers the initial status request until background polling starts', async () => {
    vi.useFakeTimers()
    try {
      const oauth = vi.fn(() => ok([]))
      const controller = new McpOAuthCardController({ mcp: { oauth } } as never)

      expect(oauth).not.toHaveBeenCalled()
      const stop = controller.startPolling()
      await vi.advanceTimersByTimeAsync(0)
      expect(oauth).toHaveBeenCalledOnce()
      stop()
      controller.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('announces a newly discovered unauthorized server once', async () => {
    vi.useFakeTimers()
    try {
      const oauth = vi.fn()
        .mockImplementationOnce(() => ok([server({ authorizationUrl: 'https://auth.example/one' })]))
        .mockImplementationOnce(() => ok([server({ authorizationUrl: 'https://auth.example/two' })]))
        .mockImplementationOnce(() => ok([
          server({ authorizationUrl: 'https://auth.example/two' }),
          { serverName: 'second', oauth: true, connected: false, authorized: false, authorizationUrl: 'https://auth.example/second', tools: [] },
          { serverName: 'waiting', oauth: true, connected: false, authorized: false, tools: [] },
          { serverName: 'authorized', oauth: true, connected: true, authorized: true, tools: [] },
        ]))
      const notice = vi.fn()
      const controller = new McpOAuthCardController({ mcp: { oauth } } as never, notice)
      const stop = controller.startPolling()

      await vi.advanceTimersByTimeAsync(0)
      expect(notice).toHaveBeenCalledWith('remote')
      await vi.advanceTimersByTimeAsync(2500)
      expect(notice).toHaveBeenCalledOnce()
      await vi.advanceTimersByTimeAsync(2500)
      expect(notice).toHaveBeenLastCalledWith('second')
      // A server that still lacks an authorization URL has no button to
      // offer, so it raises no notice.
      expect(notice).not.toHaveBeenCalledWith('waiting')
      stop()
      controller.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('persists an authorization notice across controller instances until authorization completes', async () => {
    let announced = new Set<string>()
    const noticeStore = {
      load: () => [...announced],
      save: (serverNames: readonly string[]) => { announced = new Set(serverNames) },
    }
    const oauth = vi.fn()
      .mockImplementationOnce(() => ok([server({ authorizationUrl: 'https://auth.example/one' })]))
      .mockImplementationOnce(() => ok([server({ authorizationUrl: 'https://auth.example/two' })]))
      .mockImplementationOnce(() => ok([server({ authorized: true, connected: true })]))
      .mockImplementationOnce(() => ok([server({ authorizationUrl: 'https://auth.example/three' })]))
    const firstNotice = vi.fn()
    const first = new McpOAuthCardController({ mcp: { oauth } } as never, firstNotice, noticeStore)
    first.inject().refresh()
    await vi.waitFor(() => { expect(firstNotice).toHaveBeenCalledWith('remote') })
    first.dispose()

    const secondNotice = vi.fn()
    const second = new McpOAuthCardController({ mcp: { oauth } } as never, secondNotice, noticeStore)
    second.inject().refresh()
    await vi.waitFor(() => { expect(oauth).toHaveBeenCalledTimes(2) })
    expect(secondNotice).not.toHaveBeenCalled()
    second.dispose()

    const authorized = new McpOAuthCardController({ mcp: { oauth } } as never, () => {}, noticeStore)
    authorized.inject().refresh()
    await vi.waitFor(() => { expect(oauth).toHaveBeenCalledTimes(3) })
    authorized.dispose()

    const thirdNotice = vi.fn()
    const third = new McpOAuthCardController({ mcp: { oauth } } as never, thirdNotice, noticeStore)
    third.inject().refresh()
    await vi.waitFor(() => { expect(thirdNotice).toHaveBeenCalledWith('remote') })
    third.dispose()
  })

  it('retains known controls when a later status request is unavailable', async () => {
    const oauth = vi.fn()
      .mockImplementationOnce(() => ok([server({ tools: [{ name: 'mcp__remote__search', description: 'Search', enabled: true }] })]))
      .mockImplementationOnce(() => Promise.resolve({ result: { ok: false, error: { code: 'offline' } } }))
    const controller = new McpOAuthCardController({ mcp: { oauth } } as never)
    const face = controller.inject()

    face.refresh()
    await vi.waitFor(() => { expect(face.hooks.mcpOAuthCard.getSnapshot().servers).toHaveLength(1) })
    face.refresh()
    await vi.waitFor(() => { expect(face.hooks.mcpOAuthCard.getSnapshot().unavailable).toBe(true) })
    expect(face.hooks.mcpOAuthCard.getSnapshot().servers[0]?.tools).toEqual([
      { name: 'mcp__remote__search', description: 'Search', enabled: true },
    ])
    controller.dispose()
  })

  it('ignores an older status response after a newer refresh wins', async () => {
    const first = deferred<ReturnType<typeof ok> extends Promise<infer Value> ? Value : never>()
    const oauth = vi.fn()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => ok([{ serverName: 'new', oauth: true, connected: false, authorized: false, tools: [] }]))
    const controller = new McpOAuthCardController({ mcp: { oauth } } as never)
    const face = controller.inject()
    face.refresh()
    face.refresh()
    await vi.waitFor(() => { expect(oauth).toHaveBeenCalledTimes(2) })
    first.resolve({ result: { ok: true, value: { servers: [server({ serverName: 'old' })] } } })
    await vi.waitFor(() => { expect(face.hooks.mcpOAuthCard.getSnapshot().servers[0]?.serverName).toBe('new') })
    controller.dispose()
  })

  it('requests reconnect and tool selection, then re-reads the sanitized status', async () => {
    const oauth = vi.fn()
      .mockImplementationOnce(() => ok([server({ tools: [{ name: 'mcp__remote__search', description: 'Search', enabled: true }] })]))
      .mockImplementationOnce(() => ok([server({ tools: [{ name: 'mcp__remote__search', description: 'Search', enabled: true }] })]))
      .mockImplementationOnce(() => ok([server({ tools: [{ name: 'mcp__remote__search', description: 'Search', enabled: false }] })]))
    const reconnect = vi.fn(() => Promise.resolve({ result: { ok: true, value: {} } }))
    const setToolEnabled = vi.fn(() => Promise.resolve({ result: { ok: true, value: {} } }))
    const controller = new McpOAuthCardController({ mcp: { oauth, reconnect, setToolEnabled } } as never)
    const face = controller.inject()
    face.refresh()
    await vi.waitFor(() => { expect(face.hooks.mcpOAuthCard.getSnapshot().servers).toHaveLength(1) })

    face.reconnect('remote')
    await vi.waitFor(() => { expect(reconnect).toHaveBeenCalledWith({ serverName: 'remote' }) })
    await vi.waitFor(() => { expect(face.hooks.mcpOAuthCard.getSnapshot().reconnectingServer).toBeUndefined() })

    face.setToolEnabled('remote', 'mcp__remote__search', false)
    await vi.waitFor(() => {
      expect(setToolEnabled).toHaveBeenCalledWith({
        serverName: 'remote', toolName: 'mcp__remote__search', enabled: false,
      })
    })
    await vi.waitFor(() => { expect(face.hooks.mcpOAuthCard.getSnapshot().servers[0]?.tools[0]?.enabled).toBe(false) })
    controller.dispose()
  })

  it('forwards the browser page origin as publicOrigin on login and manual reconnect', async () => {
    const oauth = vi.fn(() => ok([server()]))
    const reconnect = vi.fn(() => Promise.resolve({ result: { ok: true, value: {} } }))
    const controller = new McpOAuthCardController({ mcp: { oauth, reconnect, logout: vi.fn() } } as never)
    const face = controller.inject()
    // The controller reads location.origin at call time; stub the global like a
    // tunnel deployment would surface it. A 'null' origin (sandboxed) is omitted.
    vi.stubGlobal('location', { origin: 'https://dsh.stevessr.eu.org' })
    try {
      face.login('remote')
      await vi.waitFor(() => {
        expect(reconnect).toHaveBeenCalledWith({ serverName: 'remote', publicOrigin: 'https://dsh.stevessr.eu.org' })
      })
    } finally {
      vi.unstubAllGlobals()
    }
    controller.dispose()
  })

  it('omits publicOrigin when the browser origin is null or unavailable', async () => {
    const oauth = vi.fn(() => ok([server()]))
    const reconnect = vi.fn(() => Promise.resolve({ result: { ok: true, value: {} } }))
    const controller = new McpOAuthCardController({ mcp: { oauth, reconnect, logout: vi.fn() } } as never)
    const face = controller.inject()
    vi.stubGlobal('location', { origin: 'null' })
    try {
      face.reconnect('remote')
      await vi.waitFor(() => { expect(reconnect).toHaveBeenCalledWith({ serverName: 'remote' }) })
    } finally {
      vi.unstubAllGlobals()
    }
    controller.dispose()
  })

  it('starts OAuth login with reconnect and removes authorization on logout', async () => {
    const oauth = vi.fn(() => ok([server()]))
    const reconnect = vi.fn(() => Promise.resolve({ result: { ok: true, value: {} } }))
    const logout = vi.fn(() => Promise.resolve({ result: { ok: true, value: {} } }))
    const controller = new McpOAuthCardController({ mcp: { oauth, reconnect, logout } } as never)
    const face = controller.inject()

    face.login('remote')
    await vi.waitFor(() => { expect(reconnect).toHaveBeenCalledWith({ serverName: 'remote' }) })
    await vi.waitFor(() => { expect(face.hooks.mcpOAuthCard.getSnapshot().authenticatingServer).toBeUndefined() })

    face.logout('remote')
    await vi.waitFor(() => { expect(logout).toHaveBeenCalledWith({ serverName: 'remote' }) })
    await vi.waitFor(() => { expect(face.hooks.mcpOAuthCard.getSnapshot().authenticatingServer).toBeUndefined() })
    controller.dispose()
  })

  it('does not reschedule a poll after stopping an in-flight request', async () => {
    vi.useFakeTimers()
    try {
      const pending = deferred<ReturnType<typeof ok> extends Promise<infer Value> ? Value : never>()
      const oauth = vi.fn(() => pending.promise)
      const controller = new McpOAuthCardController({ mcp: { oauth } } as never)
      const stop = controller.startPolling()
      await vi.advanceTimersByTimeAsync(0)
      stop()
      pending.resolve({ result: { ok: true, value: { servers: [] } } })
      vi.runAllTicks()
      expect(vi.getTimerCount()).toBe(0)
      controller.dispose()
    } finally {
      vi.useRealTimers()
    }
  })
})
