// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import type { SessionId, SessionListState, WorkspaceListState } from '@deepseek-ai/dsh-client-runtime/client'

const ghostty = vi.hoisted(() => {
  class MockFitAddon {
    fit = vi.fn()
    dispose = vi.fn()
  }
  class MockTerminal {
    static instances: MockTerminal[] = []
    readonly writes: string[] = []
    private dataHandler: ((data: string) => void) | undefined
    private resizeHandler: ((size: { cols: number; rows: number }) => void) | undefined
    constructor() { MockTerminal.instances.push(this) }
    open = vi.fn()
    loadAddon = vi.fn()
    write = vi.fn((data: string) => { this.writes.push(data) })
    reset = vi.fn()
    focus = vi.fn()
    dispose = vi.fn()
    onData = vi.fn((handler: (data: string) => void) => {
      this.dataHandler = handler
      return { dispose: vi.fn() }
    })
    onResize = vi.fn((handler: (size: { cols: number; rows: number }) => void) => {
      this.resizeHandler = handler
      return { dispose: vi.fn() }
    })
    emitData(data: string): void { this.dataHandler?.(data) }
    emitResize(cols: number, rows: number): void { this.resizeHandler?.({ cols, rows }) }
  }
  return { init: vi.fn(async () => {}), FitAddon: MockFitAddon, Terminal: MockTerminal }
})
vi.mock('ghostty-web', () => ghostty)
import type { PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import { TerminalOverlay } from '../src/client/TerminalOverlay.tsx'
import { TerminalTrigger } from '../src/client/TerminalTrigger.tsx'
import { zh } from '../src/client/locales.ts'
import { createTerminalStore } from '../src/client/store.ts'
import type { TerminalUiInjected } from '../src/client/props.ts'

const SESSION = 'session' as SessionId
const t = makeTranslate(zh)

type StoreProps = PropsStore<ReturnType<typeof createTerminalStore>>

function sessionProps(current: SessionId | undefined): {
  useSessions: <T>(select: (state: SessionListState) => T) => T
  useWorkspaces: <T>(select: (state: WorkspaceListState) => T) => T
} {
  const state = {
    ids: current === undefined ? [] : [current],
    byId: {},
    current,
    phase: 'ready',
    subagentsByParent: {},
    jobsBySession: {},
    currentAddress: undefined,
  } satisfies SessionListState
  return {
    useSessions: select => select(state),
    useWorkspaces: function unusedWorkspace<T>(_select: (state: WorkspaceListState) => T): T { throw new Error('unused') },
  }
}

function baseInjected(): TerminalUiInjected {
  return {
    openTerminal: vi.fn(),
    readTerminal: vi.fn(async () => ({ chunks: [], cursor: 0, truncated: false })),
    writeTerminal: vi.fn(async () => {}),
    resizeTerminal: vi.fn(async () => {}),
    closeTerminal: vi.fn(async () => {}),
  }
}

function storeProps() {
  const handle = createTerminalStore()
  const instance = handle.create()
  const props: StoreProps = {
    useStore: select => select(instance.getSnapshot()),
    actions: instance.actions,
  }
  return { instance, props }
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  ghostty.init.mockReset()
  ghostty.init.mockResolvedValue(undefined)
  ghostty.Terminal.instances.length = 0
  vi.restoreAllMocks()
})

describe('TerminalTrigger', () => {
  it('opens the selected session and closes the shared panel', () => {
    const { instance, props } = storeProps()
    const injected = {
      ...baseInjected(),
      closeTerminal: vi.fn(async () => { instance.actions.hide() }),
    }
    const all = { ...props, ...sessionProps(SESSION), ...injected, wide: true, t }
    render(<TerminalTrigger {...all} />)
    fireEvent.click(screen.getByRole('button', { name: zh.open }))
    expect(injected.openTerminal).toHaveBeenCalledWith(SESSION)

    instance.actions.opened('pty-1', SESSION, '\u001b]133;D;0\u0007dsh> ', 1)
    cleanup()
    render(<TerminalTrigger {...all} />)
    fireEvent.click(screen.getByRole('button', { name: zh.close }))
    expect(injected.closeTerminal).toHaveBeenCalledWith(SESSION, 'pty-1')
    expect(instance.getSnapshot().visible).toBe(false)
  })

  it('disables the action when no session is selected', () => {
    const { props } = storeProps()
    const injected = baseInjected()
    render(<TerminalTrigger {...props} {...sessionProps(undefined)} {...injected} wide={true} t={t} />)
    const button = screen.getByRole('button', { name: zh.open }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    Object.defineProperty(button, 'disabled', { configurable: true, value: false, writable: true })
    button.removeAttribute('disabled')
    fireEvent.click(button)
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(injected.openTerminal).not.toHaveBeenCalled()
  })

  it('shows an opening action and surfaces close failures', async () => {
    const opening = storeProps()
    opening.instance.actions.begin(SESSION)
    render(<TerminalTrigger {...opening.props} {...sessionProps(SESSION)} {...baseInjected()} wide={false} t={t} />)
    expect(screen.getByRole('button', { name: zh.close }).getAttribute('disabled')).not.toBeNull()
    cleanup()

    const failed = storeProps()
    failed.instance.actions.opened('pty-1', SESSION, '\u001b]133;D;0\u0007dsh> ', 1)
    const closeTerminal = vi.fn()
      .mockRejectedValueOnce(new Error('close error'))
      .mockRejectedValueOnce('close failed')
    const injected = { ...baseInjected(), closeTerminal }
    render(<TerminalTrigger {...failed.props} {...sessionProps(SESSION)} {...injected} wide={false} t={t} />)
    fireEvent.click(screen.getByRole('button', { name: zh.close }))
    await act(async () => { await Promise.resolve() })
    expect(failed.instance.getSnapshot().error).toBe('close error')
    fireEvent.click(screen.getByRole('button', { name: zh.close }))
    await act(async () => { await Promise.resolve() })
    expect(failed.instance.getSnapshot().error).toBe('close failed')
    cleanup()

    const missing = storeProps()
    missing.instance.actions.setError('not opened')
    render(<TerminalTrigger {...missing.props} {...sessionProps(SESSION)} {...baseInjected()} wide={false} t={t} />)
    fireEvent.click(screen.getByRole('button', { name: zh.close }))
    expect(missing.instance.getSnapshot().visible).toBe(false)
  })
})

describe('TerminalOverlay', () => {
  it('mounts Ghostty, polls raw chunks, forwards input and resize, interrupts, and closes', async () => {
    vi.useFakeTimers()
    const { instance, props } = storeProps()
    instance.actions.opened('pty-1', SESSION, '\u001b]133;D;0\u0007dsh> ', 1)
    const injected = baseInjected()
    const all = { ...props, ...sessionProps(SESSION), ...injected, t }
    render(<TerminalOverlay {...all} />)

    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    const terminal = ghostty.Terminal.instances.at(-1)!
    expect(terminal.writes).toContain('\u001b]133;D;0\u0007dsh> ')
    expect(injected.readTerminal).toHaveBeenCalledWith(SESSION, 'pty-1', 1)
    act(() => { vi.advanceTimersByTime(250) })
    await act(async () => { await Promise.resolve() })
    expect(injected.readTerminal).toHaveBeenCalledTimes(2)

    terminal.emitData('pwd')
    terminal.emitResize(100, 30)
    fireEvent.click(screen.getByRole('button', { name: zh.interrupt }))
    expect(injected.writeTerminal).toHaveBeenCalledWith(SESSION, 'pty-1', 'pwd')
    expect(injected.writeTerminal).toHaveBeenCalledWith(SESSION, 'pty-1', '\u0003')
    expect(injected.resizeTerminal).toHaveBeenCalledWith(SESSION, 'pty-1', 100, 30)

    fireEvent.click(screen.getByRole('button', { name: zh.close }))
    expect(injected.closeTerminal).toHaveBeenCalledWith(SESSION, 'pty-1')
    vi.useRealTimers()
  })

  it('resets the emulator when the raw reader reports a retained gap', async () => {
    const { instance, props } = storeProps()
    instance.actions.opened('pty-1', SESSION, 'initial', 1)
    const readTerminal = vi.fn(async () => ({ chunks: ['recovered'], cursor: 4, truncated: true }))
    render(<TerminalOverlay {...props} {...sessionProps(SESSION)} {...baseInjected()} readTerminal={readTerminal} t={t} />)
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    const terminal = ghostty.Terminal.instances.at(-1)!
    expect(terminal.reset).toHaveBeenCalled()
    expect(terminal.writes).toContain('recovered')
    expect(readTerminal).toHaveBeenCalledWith(SESSION, 'pty-1', 1)
  })

  it('reports raw polling failures from the host', async () => {
    const { instance, props } = storeProps()
    instance.actions.opened('pty-1', SESSION, 'initial', 1)
    const injected = {
      ...baseInjected(),
      readTerminal: vi.fn(async () => { throw 'poll failed' }),
    }
    render(<TerminalOverlay {...props} {...sessionProps(SESSION)} {...injected} t={t} />)
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(instance.getSnapshot().error).toBe('poll failed')
  })

  it('formats Error polling failures', async () => {
    const { instance, props } = storeProps()
    instance.actions.opened('pty-1', SESSION, 'initial', 1)
    const injected = {
      ...baseInjected(),
      readTerminal: vi.fn(async () => { throw new Error('poll error') }),
    }
    render(<TerminalOverlay {...props} {...sessionProps(SESSION)} {...injected} t={t} />)
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(instance.getSnapshot().error).toBe('poll error')
  })

  it('reports input, resize, and close failures', async () => {
    const { instance, props } = storeProps()
    instance.actions.opened('pty-1', SESSION, 'initial', 1)
    const injected = {
      ...baseInjected(),
      writeTerminal: vi.fn().mockRejectedValueOnce(new Error('write failed')).mockRejectedValueOnce('write raw failure'),
      resizeTerminal: vi.fn().mockRejectedValueOnce(new Error('resize failed')).mockRejectedValueOnce('resize raw failure'),
      closeTerminal: vi.fn().mockRejectedValueOnce(new Error('close failed')).mockRejectedValueOnce('close raw failure'),
    }
    render(<TerminalOverlay {...props} {...sessionProps(SESSION)} {...injected} t={t} />)
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    const terminal = ghostty.Terminal.instances.at(-1)!
    terminal.emitData('first')
    await act(async () => { await Promise.resolve() })
    expect(instance.getSnapshot().error).toBe('write failed')
    terminal.emitResize(80, 24)
    await act(async () => { await Promise.resolve() })
    expect(instance.getSnapshot().error).toBe('resize failed')
    fireEvent.click(screen.getByRole('button', { name: zh.close }))
    await act(async () => { await Promise.resolve() })
    expect(instance.getSnapshot().error).toBe('close failed')

    terminal.emitData('second')
    await act(async () => { await Promise.resolve() })
    expect(instance.getSnapshot().error).toBe('write raw failure')
    terminal.emitResize(81, 25)
    await act(async () => { await Promise.resolve() })
    expect(instance.getSnapshot().error).toBe('resize raw failure')
    fireEvent.click(screen.getByRole('button', { name: zh.close }))
    await act(async () => { await Promise.resolve() })
    expect(instance.getSnapshot().error).toBe('close raw failure')
  })

  it('does not publish a late polling failure after unmount', async () => {
    const { instance, props } = storeProps()
    instance.actions.opened('pty-1', SESSION, 'initial', 1)
    let rejectRead!: (reason: unknown) => void
    const injected = {
      ...baseInjected(),
      readTerminal: vi.fn(() => new Promise<never>((_resolve, reject) => { rejectRead = reject })),
    }
    render(<TerminalOverlay {...props} {...sessionProps(SESSION)} {...injected} t={t} />)
    await act(async () => { await Promise.resolve() })
    cleanup()
    rejectRead(new Error('late poll failure'))
    await act(async () => { await Promise.resolve() })
    expect(instance.getSnapshot().error).toBeUndefined()
  })

  it('ignores raw output that settles after unmount', async () => {
    const { instance, props } = storeProps()
    instance.actions.opened('pty-1', SESSION, 'initial', 1)
    type RawRead = { chunks: string[]; cursor: number; truncated: boolean }
    let resolveRead!: (value: RawRead) => void
    const injected = {
      ...baseInjected(),
      readTerminal: vi.fn(() => new Promise<RawRead>((resolve) => { resolveRead = resolve })),
    }
    render(<TerminalOverlay {...props} {...sessionProps(SESSION)} {...injected} t={t} />)
    await act(async () => { await Promise.resolve() })
    cleanup()
    resolveRead({ chunks: ['late'], cursor: 2, truncated: false })
    await act(async () => { await Promise.resolve() })
    expect(instance.getSnapshot().error).toBeUndefined()
  })

  it('does not initialize Ghostty after the overlay unmounts', async () => {
    let resolveInit!: () => void
    ghostty.init.mockImplementationOnce(() => new Promise<void>((resolve) => { resolveInit = resolve }))
    const pending = storeProps()
    pending.instance.actions.opened('pty-1', SESSION, 'initial', 1)
    render(<TerminalOverlay {...pending.props} {...sessionProps(SESSION)} {...baseInjected()} t={t} />)
    cleanup()
    resolveInit()
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(ghostty.Terminal.instances).toHaveLength(0)
  })

  it('reports emulator initialization and interrupt failures', async () => {
    ghostty.init.mockRejectedValueOnce('init failed')
    const failedInit = storeProps()
    failedInit.instance.actions.opened('pty-1', SESSION, 'initial', 1)
    render(<TerminalOverlay {...failedInit.props} {...sessionProps(SESSION)} {...baseInjected()} t={t} />)
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(failedInit.instance.getSnapshot().error).toBe('init failed')
    cleanup()

    const failedInterrupt = storeProps()
    failedInterrupt.instance.actions.opened('pty-1', SESSION, 'initial', 1)
    const injected = { ...baseInjected(), writeTerminal: vi.fn(async () => { throw new Error('interrupt failed') }) }
    render(<TerminalOverlay {...failedInterrupt.props} {...sessionProps(SESSION)} {...injected} t={t} />)
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    const terminal = ghostty.Terminal.instances.at(-1)!
    fireEvent.click(screen.getByRole('button', { name: zh.interrupt }))
    await act(async () => { await Promise.resolve() })
    expect(failedInterrupt.instance.getSnapshot().error).toBe('interrupt failed')
    terminal.emitData('input')
    await act(async () => { await Promise.resolve() })
  })

  it('renders opening, hidden, and missing-session states without sending input', () => {
    const initialHidden = storeProps()
    render(<TerminalOverlay {...initialHidden.props} {...sessionProps(SESSION)} {...baseInjected()} t={t} />)
    expect(screen.queryByRole('dialog')).toBeNull()
    cleanup()

    const opening = storeProps()
    opening.instance.actions.begin(SESSION)
    render(<TerminalOverlay {...opening.props} {...sessionProps(SESSION)} {...baseInjected()} t={t} />)
    expect(screen.getByText(zh.opening)).toBeTruthy()
    cleanup()

    const hidden = storeProps()
    hidden.instance.store.set({ visible: true, status: 'open', sessionId: SESSION, initialOutput: '', outputCursor: 0 })
    const injected = baseInjected()
    render(<TerminalOverlay {...hidden.props} {...sessionProps(SESSION)} {...injected} t={t} />)
    fireEvent.click(screen.getByRole('button', { name: zh.interrupt }))
    expect(injected.writeTerminal).not.toHaveBeenCalled()
  })

  it('renders the error state and hides before a terminal exists', () => {
    const { instance, props } = storeProps()
    instance.actions.setError('连接失败')
    const injected = {
      ...baseInjected(),
      closeTerminal: vi.fn(async () => { instance.actions.hide() }),
    }
    render(<TerminalOverlay {...props} {...sessionProps(SESSION)} {...injected} t={t} />)
    expect(screen.getAllByText('连接失败')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: zh.close }))
    expect(instance.getSnapshot().visible).toBe(false)
  })
})
