/** Browser plugin for the loopback interactive terminal panel. */

import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import type {} from '@deepseek-ai/dsh-client-connection/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import { createTerminalController } from './controller.ts'
import { en, NS, zh, type TerminalKey } from './locales.ts'
import { TerminalOverlay } from './TerminalOverlay.tsx'
import { TerminalTrigger } from './TerminalTrigger.tsx'
import type { BakedActions } from '@deepseek-ai/dsh-client-ui-slots'
import type { TerminalUiActions, TerminalUiState } from './store.ts'
import { createTerminalStore } from './store.ts'

type TerminalUiBoundActions = BakedActions<TerminalUiState, TerminalUiActions>

/** Client-side locale namespace declaration. */
declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    terminal: TerminalKey
  }
}

/** Services required by the browser terminal UI. */
export const inject = ['connection', 'slots', 'locale']

/** Register the sidebar action, shared state, and frame overlay. */
export function apply(ctx: ClientContext): void {
  const store = createTerminalStore()
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-terminal: dictionaries')
  const injectTerminal = (actions: TerminalUiBoundActions) => createTerminalController(ctx.connection.rpc, actions)

  ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
    name: 'sidebar.footer.action',
    id: 'terminal',
    order: 30,
    locale: NS,
    store,
    inject: injectTerminal,
  }, TerminalTrigger))

  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'terminal',
    order: 80,
    locale: NS,
    store,
    inject: injectTerminal,
  }, TerminalOverlay))
}
