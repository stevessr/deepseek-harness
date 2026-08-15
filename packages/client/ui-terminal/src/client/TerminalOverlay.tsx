import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { IconCloseOutline16, IconStopFill16 } from '@deepseek-ai/dsh-client-ui-primitives'
import css from './Terminal.module.css'
import type { TerminalOverlayProps } from './props.ts'

/** Frame-wide line-oriented terminal overlay. */
export function TerminalOverlay(props: TerminalOverlayProps): ReactNode {
  const visible = props.useStore(state => state.visible)
  const status = props.useStore(state => state.status)
  const sessionId = props.useStore(state => state.sessionId)
  const terminalId = props.useStore(state => state.terminalId)
  const output = props.useStore(state => state.output)
  const error = props.useStore(state => state.error)
  const [draft, setDraft] = useState('')
  const outputRef = useRef<HTMLPreElement>(null)

  const refreshTerminal = props.refreshTerminal
  const setError = props.actions.setError
  useEffect(() => {
    if (status !== 'open' || sessionId === undefined || terminalId === undefined) return
    let disposed = false
    const refresh = (): void => {
      void refreshTerminal(sessionId, terminalId).catch((reason: unknown) => {
        if (!disposed) setError(reason instanceof Error ? reason.message : String(reason))
      })
    }
    refresh()
    const timer = setInterval(refresh, 500)
    return () => {
      disposed = true
      clearInterval(timer)
    }
  }, [refreshTerminal, sessionId, setError, status, terminalId])

  useLayoutEffect(() => {
    const element = outputRef.current
    if (element !== null) element.scrollTop = element.scrollHeight
  }, [output])

  if (!visible) return null

  const close = (): void => {
    if (sessionId === undefined) {
      props.actions.hide()
      return
    }
    void props.closeTerminal(sessionId, terminalId).catch((reason: unknown) => {
      props.actions.setError(reason instanceof Error ? reason.message : String(reason))
    })
  }

  const send = (data: string): void => {
    if (sessionId === undefined || terminalId === undefined || data.length === 0) return
    void props.writeTerminal(sessionId, terminalId, data).then(
      () => { void props.refreshTerminal(sessionId, terminalId) },
      (reason: unknown) => { props.actions.setError(reason instanceof Error ? reason.message : String(reason)) },
    )
  }

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    if (draft.length === 0) return
    send(`${draft}\r`)
    setDraft('')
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
      <pre ref={outputRef} className={css.output} aria-live="polite">{error === undefined ? output : `${output}\n${error}`}</pre>
      <form className={css.inputRow} onSubmit={submit}>
        <span className={css.prompt} aria-hidden="true">$</span>
        <input
          className={css.input}
          value={draft}
          onChange={(event) => { setDraft(event.target.value) }}
          disabled={status !== 'open'}
          aria-label={props.t('input')}
          autoComplete="off"
          spellCheck={false}
        />
        <button type="button" className={css.controlButton} onClick={() => { send('\u0003') }} disabled={status !== 'open'} title={props.t('interrupt')} aria-label={props.t('interrupt')}>
          <IconStopFill16 size={14} />
        </button>
      </form>
    </section>
  )
}
