/**
 * Cost settings plugin, browser half: registers the Cost page in the
 * settings panel over the api cost domain, with the models.dev refresh
 * action, the whole-user spend summary, and the manual price editor.
 * Export discipline: packages/client/AGENTS.md.
 */
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import type { ConnectionHandle } from '@deepseek-ai/dsh-api-remotes/client'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-web-react'
// Type-only: pulls the shell's SlotMap merge (the 'settings.section' entry).
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: pulls the ctx.remote merge for pushed settings invalidations.
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import { CostSection } from './CostSection.tsx'
import type { CostSectionInjected } from './CostSection.tsx'
import { CostSettingsStore } from './store.ts'
import { en, zh, type CostKey } from './locales.ts'

export type { CostSectionInjected, CostSectionProps } from './CostSection.tsx'
export type { CostSettingsState } from './store.ts'
export type { CostKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The Cost page copy. */
    'settings.cost': CostKey
  }
}

/** Dictionary namespace owned by this plugin. */
const NS = 'settings.cost'

/**
 * Refetch the page snapshot only after its first load: an unopened Cost
 * page must not fetch on background invalidations.
 * @param controller - the page store.
 */
export function refreshIfLoaded(controller: CostSettingsStore): void {
  if (controller.store.getSnapshot().status === 'idle') return
  void controller.load()
}

/** Required services (cordis fiber inject). */
export const inject = ['slots', 'locale', 'connection', 'remote']

/**
 * Register the Cost section once the settings.section declaration is on the
 * ledger, wire its store to the connection, and keep it fresh on every
 * pushed settings invalidation.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-settings-cost: copy dictionaries')

  const connection = ctx.get('connection') as ConnectionHandle
  const controller = new CostSettingsStore(connection.api)
  const useSnapshot = bindSnapshotSelector(controller.store)
  const t = ctx.locale.bind(NS) as CostSectionInjected['t']
  const injected = (): CostSectionInjected => ({
    controller,
    useSnapshot,
    api: connection.api,
    t,
  })

  ctx.effect(() => {
    const disposers = [
      ctx.remote.$on('settings/document-updated', () => { refreshIfLoaded(controller) }),
      ctx.on('connection/reset', () => { refreshIfLoaded(controller) }),
    ]
    return () => { for (const dispose of disposers) dispose() }
  }, 'ui-settings-cost: pushed invalidations')

  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'cost',
    order: 20,
    label: () => t('nav'),
    inject: injected,
  }, CostSection))
}
