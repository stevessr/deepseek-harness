import type { PropsLocale, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type { WebTerminalReadOutputView } from '@deepseek-ai/dsh-terminal-web'
import type { createTerminalStore } from './store.ts'

/** Calls supplied by the apply closure to the human terminal components. */
export interface TerminalUiInjected {
  openTerminal: (sessionId: string) => void
  readTerminal: (sessionId: string, terminalId: string, cursor: number) => Promise<WebTerminalReadOutputView>
  writeTerminal: (sessionId: string, terminalId: string, data: string) => Promise<void>
  resizeTerminal: (sessionId: string, terminalId: string, cols: number, rows: number) => Promise<void>
  closeTerminal: (sessionId: string, terminalId?: string) => Promise<void>
}

/** Full props for the sidebar trigger. */
export type TerminalTriggerProps =
  & PropsRuntime<'sidebar.footer.action'>
  & PropsStore<ReturnType<typeof createTerminalStore>>
  & TerminalUiInjected
  & PropsLocale<'terminal'>

/** Full props for the frame-wide terminal overlay. */
export type TerminalOverlayProps =
  & PropsRuntime<'shell.overlay'>
  & PropsStore<ReturnType<typeof createTerminalStore>>
  & TerminalUiInjected
  & PropsLocale<'terminal'>
