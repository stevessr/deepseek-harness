// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import type { SessionId, SessionListState, WorkspaceListState } from '@deepseek-ai/dsh-client-runtime/client'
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
    refreshTerminal: vi.fn(async () => {}),
    writeTerminal: vi.fn(async () => {}),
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

    instance.actions.opened('pty-1', SESSION, 'dsh> ')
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
    failed.instance.actions.opened('pty-1', SESSION, 'dsh> ')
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
  it('polls output, submits raw lines, interrupts, and closes the PTY', async () => {
    vi.useFakeTimers()
    const { instance, props } = storeProps()
    instance.actions.opened('pty-1', SESSION, 'dsh> ')
    const injected = baseInjected()
    const all = { ...props, ...sessionProps(SESSION), ...injected, t }
    render(<TerminalOverlay {...all} />)

    await act(async () => { await Promise.resolve() })
    expect(injected.refreshTerminal).toHaveBeenCalledWith(SESSION, 'pty-1')
    act(() => { vi.advanceTimersByTime(500) })
    expect(injected.refreshTerminal).toHaveBeenCalledTimes(2)

    const input = screen.getByRole('textbox', { name: zh.input })
    fireEvent.submit(input.closest('form')!)
    fireEvent.change(input, { target: { value: 'pwd' } })
    fireEvent.submit(input.closest('form')!)
    expect(injected.writeTerminal).toHaveBeenCalledWith(SESSION, 'pty-1', 'pwd\r')

    fireEvent.click(screen.getByRole('button', { name: zh.interrupt }))
    expect(injected.writeTerminal).toHaveBeenCalledWith(SESSION, 'pty-1', '\u0003')
    await act(async () => { await Promise.resolve() })

    fireEvent.click(screen.getByRole('button', { name: zh.close }))
    expect(injected.closeTerminal).toHaveBeenCalledWith(SESSION, 'pty-1')
  })

  it('reports a polling failure from the host', async () => {
    const { instance, props } = storeProps()
    instance.actions.opened('pty-1', SESSION, 'dsh> ')
    const injected = {
      ...baseInjected(),
      refreshTerminal: vi.fn(async () => { throw 'poll failed' }),
    }
    render(<TerminalOverlay {...props} {...sessionProps(SESSION)} {...injected} t={t} />)
    await act(async () => { await Promise.resolve() })
    expect(instance.getSnapshot().error).toBe('poll failed')
  })

  it('formats Error polling failures', async () => {
    const { instance, props } = storeProps()
    instance.actions.opened('pty-1', SESSION, 'dsh> ')
    const injected = {
      ...baseInjected(),
      refreshTerminal: vi.fn(async () => { throw new Error('poll error') }),
    }
    render(<TerminalOverlay {...props} {...sessionProps(SESSION)} {...injected} t={t} />)
    await act(async () => { await Promise.resolve() })
    expect(instance.getSnapshot().error).toBe('poll error')
  })

  it('reports write and close failures', async () => {
    const { instance, props } = storeProps()
    instance.actions.opened('pty-1', SESSION, 'dsh> ')
    const injected = {
      ...baseInjected(),
      writeTerminal: vi.fn()
        .mockRejectedValueOnce(new Error('write failed'))
        .mockRejectedValueOnce('write raw failure'),
      closeTerminal: vi.fn()
        .mockRejectedValueOnce(new Error('close failed'))
        .mockRejectedValueOnce('close raw failure'),
    }
    render(<TerminalOverlay {...props} {...sessionProps(SESSION)} {...injected} t={t} />)
    const input = screen.getByRole('textbox', { name: zh.input })
    fireEvent.change(input, { target: { value: 'false' } })
    fireEvent.submit(input.closest('form')!)
    await act(async () => { await Promise.resolve() })
    expect(instance.getSnapshot().error).toBe('write failed')
    fireEvent.click(screen.getByRole('button', { name: zh.close }))
    await act(async () => { await Promise.resolve() })
    expect(instance.getSnapshot().error).toBe('close failed')

    cleanup()
    const rawWrite = storeProps()
    rawWrite.instance.actions.opened('pty-1', SESSION, 'dsh> ')
    render(<TerminalOverlay {...rawWrite.props} {...sessionProps(SESSION)} {...injected} t={t} />)
    const rawInput = screen.getByRole('textbox', { name: zh.input })
    fireEvent.change(rawInput, { target: { value: 'raw' } })
    fireEvent.submit(rawInput.closest('form')!)
    await act(async () => { await Promise.resolve() })
    expect(rawWrite.instance.getSnapshot().error).toBe('write raw failure')

    cleanup()
    const rawClose = storeProps()
    rawClose.instance.actions.opened('pty-1', SESSION, 'dsh> ')
    render(<TerminalOverlay {...rawClose.props} {...sessionProps(SESSION)} {...injected} t={t} />)
    fireEvent.click(screen.getByRole('button', { name: zh.close }))
    await act(async () => { await Promise.resolve() })
    expect(rawClose.instance.getSnapshot().error).toBe('close raw failure')
  })

  it('does not publish a refresh failure after unmount', async () => {
    const { instance, props } = storeProps()
    instance.actions.opened('pty-1', SESSION, 'dsh> ')
    let rejectRefresh!: (reason: unknown) => void
    const injected = {
      ...baseInjected(),
      refreshTerminal: vi.fn(() => new Promise<void>((_resolve, reject) => { rejectRefresh = reject })),
    }
    render(<TerminalOverlay {...props} {...sessionProps(SESSION)} {...injected} t={t} />)
    cleanup()
    rejectRefresh(new Error('late poll failure'))
    await act(async () => { await Promise.resolve() })
    expect(instance.getSnapshot().error).toBeUndefined()
  })

  it('renders opening and hidden states without sending input', () => {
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
    hidden.instance.store.set({ visible: true, status: 'open', sessionId: SESSION, output: '' })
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
