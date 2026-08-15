import { FitAddon, init, Terminal } from 'ghostty-web'
import { useEffect, useRef, type ReactNode } from 'react'
import { IconCloseOutline16, IconStopFill16 } from '@deepseek-ai/dsh-client-ui-primitives'
import css from './Terminal.module.css'
import type { TerminalOverlayProps } from './props.ts'

const OUTPUT_POLL_INTERVAL_MS = 250

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason)
}

/** Frame-wide full-screen terminal overlay backed by the owner-scoped PTY. */
export function TerminalOverlay(props: TerminalOverlayProps): ReactNode {
  const visible = props.useStore(state => state.visible)
  const status = props.useStore(state => state.status)
  const sessionId = props.useStore(state => state.sessionId)
  const terminalId = props.useStore(state => state.terminalId)
  const initialOutput = props.useStore(state => state.initialOutput)
  const outputCursor = props.useStore(state => state.outputCursor)
  const error = props.useStore(state => state.error)
  const hostRef = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<Terminal | undefined>(undefined)
  const cursorRef = useRef(outputCursor)
  const initialOutputRef = useRef(initialOutput)

  useEffect(() => {
    cursorRef.current = outputCursor
  }, [outputCursor])

  useEffect(() => {
    initialOutputRef.current = initialOutput
  }, [initialOutput])

  useEffect(() => {
    if (!visible || status !== 'open' || sessionId === undefined || terminalId === undefined) return
    const host = hostRef.current as HTMLDivElement
    let disposed = false
    let pollTimer: ReturnType<typeof setInterval> | undefined
    let terminal: Terminal | undefined
    let fit: FitAddon | undefined
    let dataSubscription: { dispose(): void } | undefined
    let resizeSubscription: { dispose(): void } | undefined

    const setError = props.actions.setError
    const readTerminal = props.readTerminal
    const writeTerminal = props.writeTerminal
    const resizeTerminal = props.resizeTerminal
    const currentSessionId = sessionId
    const currentTerminalId = terminalId

    const report = (reason: unknown): void => {
      if (!disposed) setError(messageOf(reason))
    }

    const poll = async (activeTerminal: Terminal): Promise<void> => {
      try {
        const value = await readTerminal(currentSessionId, currentTerminalId, cursorRef.current)
        if (disposed) return
        if (value.truncated) activeTerminal.reset()
        for (const chunk of value.chunks) activeTerminal.write(chunk)
        cursorRef.current = value.cursor
      } catch (reason: unknown) {
        report(reason)
      }
    }

    const setup = async (): Promise<void> => {
      try {
        await init()
        if (disposed) return
        terminal = new Terminal({
          fontFamily: 'var(--dsw-font-family-mono)',
          fontSize: 12,
          cursorBlink: true,
          theme: {
            background: 'transparent',
            foreground: 'var(--dsw-alias-label-primary)',
          },
        })
        const activeTerminal = terminal
        activeTerminal.open(host)
        fit = new FitAddon()
        activeTerminal.loadAddon(fit)
        fit.fit()
        activeTerminal.write(initialOutputRef.current)
        terminalRef.current = activeTerminal
        dataSubscription = activeTerminal.onData((data) => {
          void writeTerminal(currentSessionId, currentTerminalId, data).catch(report)
        })
        resizeSubscription = activeTerminal.onResize(({ cols, rows }) => {
          void resizeTerminal(currentSessionId, currentTerminalId, cols, rows).catch(report)
        })
        pollTimer = setInterval(() => { void poll(activeTerminal) }, OUTPUT_POLL_INTERVAL_MS)
        await poll(activeTerminal)
        // oxlint-disable-next-line typescript/no-unnecessary-condition -- Unmount can race terminal initialization.
        if (!disposed) activeTerminal.focus()
      } catch (reason: unknown) {
        report(reason)
      }
    }

    void setup()
    return () => {
      disposed = true
      if (pollTimer !== undefined) clearInterval(pollTimer)
      dataSubscription?.dispose()
      resizeSubscription?.dispose()
      fit?.dispose()
      terminal?.dispose()
      terminalRef.current = undefined
    }
  }, [props.actions, props.readTerminal, props.resizeTerminal, props.writeTerminal, sessionId, status, terminalId, visible])

  if (!visible) return null

  const close = (): void => {
    if (sessionId === undefined) {
      props.actions.hide()
      return
    }
    void props.closeTerminal(sessionId, terminalId).catch((reason: unknown) => {
      props.actions.setError(messageOf(reason))
    })
  }

  const interrupt = (): void => {
    if (sessionId === undefined || terminalId === undefined || status !== 'open') return
    void props.writeTerminal(sessionId, terminalId, '\u0003').catch((reason: unknown) => {
      props.actions.setError(messageOf(reason))
    })
    terminalRef.current?.focus()
  }

  return (
    <section className={css.panel} role="dialog" aria-label={props.t('title')}>
      <header className={css.header}>
        <strong>{props.t('title')}</strong>
        <span className={css.status}>{status === 'opening' ? props.t('opening') : status === 'error' ? props.t('error') : props.t('ready')}</span>
        <button type="button" className={css.iconButton} aria-label={props.t('close')} title={props.t('close')} onClick={close}>
          <IconCloseOutline16 size={16} />
        </button>
      </header>
      <div ref={hostRef} className={css.terminal} role="application" aria-label={props.t('input')} />
      {error !== undefined && <p className={css.error} role="alert">{error}</p>}
      <footer className={css.controls}>
        <span className={css.hint}>{props.t('hint')}</span>
        <button type="button" className={css.controlButton} onClick={interrupt} disabled={status !== 'open'} title={props.t('interrupt')} aria-label={props.t('interrupt')}>
          <IconStopFill16 size={14} />
        </button>
      </footer>
    </section>
  )
}
