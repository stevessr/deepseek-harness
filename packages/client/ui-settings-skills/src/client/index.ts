/**
 * Skills settings surface, browser half: a standalone settings section that
 * groups the Host skill-manager inventory by system, user, and each workspace,
 * and writes per-skill injection/visibility modes to the `skills` namespace.
 */

// Type-only: the generated skill-manager Remote face mounted by api-remotes.
import type {} from '@deepseek-ai/dsh-skill-manager/remote'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: the settings shell's SlotMap merge and ctx.settingsScope Context merge.
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import type { SettingsScope } from '@deepseek-ai/dsh-client-runtime/client'
import { SkillsSettingsSection } from './SkillsSettingsSection.tsx'
import {
  SkillsSettingsController,
  type SkillManagerSettingsDocument,
} from './settings-controller.ts'
import { en, zh, type SkillsSettingsLocaleKey } from './locales.ts'

export type { SkillsSettingsSectionProps } from './SkillsSettingsSection.tsx'
export type {
  SkillInventoryState,
  SkillManagerSettingsDocument,
  SkillsSettingsFace,
  SkillsSettingsState,
} from './settings-controller.ts'
export type { SkillsSettingsLocaleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Skills management section copy. */
    'settings.skills': SkillsSettingsLocaleKey
  }
}

/** Dictionary namespace owned by this plugin. */
export const NS = 'settings.skills'

/** Services required by the Settings registration and generated Remote face. */
export const inject = ['slots', 'locale', 'settingsScope', 'remote', 'remote.skillManager']

/** Contribute the grouped Skills management section to Web Settings. */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-settings-skills: dictionaries')

  const t = ctx.locale.bind(NS)
  const scope: SettingsScope<SkillManagerSettingsDocument> = ctx.settingsScope.bind({ namespace: 'skills' })
  const controller = new SkillsSettingsController(scope, {
    inventory: async () => {
      const result = await ctx.remote.skillManager.inventory()
      if (!result.ok) return { ok: false as const, error: { code: result.error.code, message: result.error.message } }
      return { ok: true as const, value: result.value }
    },
    clearOrphanedEntries: async () => {
      const result = await ctx.remote.skillManager.clearOrphanedEntries()
      if (!result.ok) return { ok: false as const, error: { code: result.error.code, message: result.error.message } }
      return { ok: true as const, value: result.value }
    },
  })

  const injected = () => controller.inject()

  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'skills',
    order: 30,
    label: () => t('nav'),
    locale: NS,
    inject: injected,
  }, SkillsSettingsSection))
}
