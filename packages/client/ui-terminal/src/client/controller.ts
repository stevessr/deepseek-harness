import type { ClientConnectionRpc } from '@deepseek-ai/dsh-client-connection/client'
import {
  terminalCloseValueSchema,
  terminalOpenValueSchema,
  terminalReadValueSchema,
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
          actions.opened(value.terminalId, sessionId, value.motd)
        })
        .catch((error: unknown) => {
          if (!request.signal.aborted) actions.setError(error instanceof Error ? error.message : String(error))
        })
        .finally(() => {
          if (pendingOpen === request) pendingOpen = undefined
        })
    },
    refreshTerminal: async (sessionId, terminalId) => {
      const result = await rpc.call('/terminal', 'read', { sessionId, terminalId, count: 10_000 })
      const value = resultValue(result, terminalReadValueSchema)
      actions.setOutput(value.text)
    },
    writeTerminal: async (sessionId, terminalId, data) => {
      const result = await rpc.call('/terminal', 'write', { sessionId, terminalId, data })
      resultValue(result, terminalWriteValueSchema)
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
