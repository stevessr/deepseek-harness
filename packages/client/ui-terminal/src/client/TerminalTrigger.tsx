import type { ReactNode } from 'react'
import { IconCodeOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import css from './Terminal.module.css'
import type { TerminalTriggerProps } from './props.ts'

/** Sidebar footer action that opens the terminal for the selected session. */
export function TerminalTrigger(props: TerminalTriggerProps): ReactNode {
  const current = props.useSessions(state => state.current)
  const visible = props.useStore(state => state.visible)
  const sessionId = props.useStore(state => state.sessionId)
  const terminalId = props.useStore(state => state.terminalId)
  const opening = props.useStore(state => state.status === 'opening')
  const label = visible ? props.t('close') : props.t('open')
  return (
    <button
      type="button"
      className={css.trigger}
      aria-label={label}
      title={label}
      disabled={current === undefined || opening}
      onClick={() => {
        if (visible) {
          if (sessionId !== undefined) {
            void props.closeTerminal(sessionId, terminalId).catch((reason: unknown) => {
              props.actions.setError(reason instanceof Error ? reason.message : String(reason))
            })
          } else {
            props.actions.hide()
          }
          return
        }
        /* v8 ignore next -- the same current check disables this control before a browser click can reach the fallback. */
        if (current !== undefined) props.openTerminal(current)
      }}
    >
      <IconCodeOutline16 size={16} />
      {props.wide && <span>{props.t('label')}</span>}
    </button>
  )
}
