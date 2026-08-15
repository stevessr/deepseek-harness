import { defineStore, type EngineStoreHandle } from '@deepseek-ai/dsh-client-runtime/client'

/** Browser-side state for one root-scoped interactive terminal panel. */
export interface TerminalUiState {
  visible: boolean
  status: 'closed' | 'opening' | 'open' | 'error'
  sessionId?: string
  terminalId?: string
  initialOutput: string
  outputCursor: number
  error?: string
}

/** Complete mutation surface used by the trigger and overlay. */
export type TerminalUiActions = {
  begin: (draft: TerminalUiState, sessionId: string) => void
  opened: (draft: TerminalUiState, terminalId: string, sessionId: string, initialOutput: string, outputCursor: number) => void
  setOutputCursor: (draft: TerminalUiState, cursor: number) => void
  setError: (draft: TerminalUiState, error: string) => void
  hide: (draft: TerminalUiState) => void
}

/** Create the root-scoped terminal UI store.
 * @returns a fresh store handle for one slot registration tree.
 */
export function createTerminalStore(): EngineStoreHandle<TerminalUiState, TerminalUiActions> {
  return defineStore({
    init: (): TerminalUiState => ({ visible: false, status: 'closed', initialOutput: '', outputCursor: 0 }),
    actions: {
      begin: (draft, sessionId: string) => {
        draft.visible = true
        draft.status = 'opening'
        draft.sessionId = sessionId
        delete draft.terminalId
        delete draft.error
        draft.initialOutput = ''
        draft.outputCursor = 0
      },
      opened: (draft, terminalId: string, sessionId: string, initialOutput: string, outputCursor: number) => {
        draft.visible = true
        draft.status = 'open'
        draft.sessionId = sessionId
        draft.terminalId = terminalId
        draft.initialOutput = initialOutput
        draft.outputCursor = outputCursor
        delete draft.error
      },
      setOutputCursor: (draft, cursor: number) => {
        draft.outputCursor = cursor
      },
      setError: (draft, error: string) => {
        draft.visible = true
        draft.status = 'error'
        draft.error = error
      },
      hide: (draft) => {
        draft.visible = false
        draft.status = 'closed'
        delete draft.sessionId
        delete draft.terminalId
        delete draft.error
        draft.initialOutput = ''
        draft.outputCursor = 0
      },
    },
  })
}
