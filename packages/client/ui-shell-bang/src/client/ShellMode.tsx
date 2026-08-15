/**
 * Renderless shell-mode marker: publishes `data-shell-mode` on a descendant
 * of the composer card while the draft starts with `!`. The package stylesheet
 * uses `:has([data-shell-mode])` to paint the card border/background and move
 * the leading `!` glyph to the card edge.
 */
import type { ReactElement } from 'react'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
// Type-only: pulls the session standard-props merge (`useInput`) for this slot.
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import css from './ShellMode.module.css'

export function ShellModeMarker({ useInput }: PropsRuntime<'conversation.input.overlay'>): ReactElement | null {
  const active = useInput(input => input.draft.trimStart().startsWith('!'))
  if (!active) return null
  return <span className={css.marker} data-shell-mode="" aria-hidden="true" />
}
