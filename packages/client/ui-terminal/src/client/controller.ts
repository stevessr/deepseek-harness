import type { ClientConnectionRpc } from '@deepseek-ai/dsh-client-connection/client'
import {
  terminalCloseValueSchema,
  terminalOpenValueSchema,
  terminalReadOutputValueSchema,
  terminalResizeValueSchema,
  terminalWriteValueSchema,
} from '@deepseek-ai/dsh-terminal-web/protocol'
import type { BakedActions } from '@deepseek-ai/dsh-client-ui-slots'
import type { TerminalUiInjected } from './props.ts'
import type { TerminalUiActions, TerminalUiState } from './store.ts'

type TerminalUiBoundActions = BakedActions<TerminalUiState, TerminalUiActions>

function resultValue<T>(result: Awaited<ReturnType<ClientConnectionRpc['call']>>, schema: { parse(value: unknown): T }): T {
  if (!result.ok) throw new Error(result.error.message)
  return schema.parse(result.value)
}

/** Build the connection-backed callbacks shared by the trigger and overlay.
 * @param rpc - browser connection RPC caller.
 * @param actions - root terminal store actions.
 * @returns callbacks for opening, reading, writing, and closing a PTY.
 */
export function createTerminalController(
  rpc: ClientConnectionRpc,
  actions: TerminalUiBoundActions,
): TerminalUiInjected {
  let pendingOpen: AbortController | undefined
  return {
    openTerminal: (sessionId) => {
      pendingOpen?.abort()
      const request = new AbortController()
      pendingOpen = request
      actions.begin(sessionId)
      void rpc.call('/terminal', 'open', { sessionId }, request.signal)
        .then((result) => {
          if (request.signal.aborted) return
          const value = resultValue(result, terminalOpenValueSchema)
          actions.opened(value.terminalId, sessionId, value.initialOutput, value.outputCursor)
        })
        .catch((error: unknown) => {
          if (!request.signal.aborted) actions.setError(error instanceof Error ? error.message : String(error))
        })
        .finally(() => {
          if (pendingOpen === request) pendingOpen = undefined
        })
    },
    readTerminal: async (sessionId, terminalId, cursor) => {
      const result = await rpc.call('/terminal', 'readOutput', { sessionId, terminalId, cursor })
      const value = resultValue(result, terminalReadOutputValueSchema)
      actions.setOutputCursor(value.cursor)
      return value
    },
    writeTerminal: async (sessionId, terminalId, data) => {
      const result = await rpc.call('/terminal', 'write', { sessionId, terminalId, data })
      resultValue(result, terminalWriteValueSchema)
    },
    resizeTerminal: async (sessionId, terminalId, cols, rows) => {
      const result = await rpc.call('/terminal', 'resize', { sessionId, terminalId, cols, rows })
      resultValue(result, terminalResizeValueSchema)
    },
    closeTerminal: async (sessionId, terminalId) => {
      if (terminalId === undefined) {
        pendingOpen?.abort()
        pendingOpen = undefined
        actions.hide()
        return
      }
      const result = await rpc.call('/terminal', 'close', { sessionId, terminalId })
      resultValue(result, terminalCloseValueSchema)
      actions.hide()
    },
  }
}
