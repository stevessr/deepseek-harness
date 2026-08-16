/** The shell plugin's card: the limits every command the agent runs is bound by. */

import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { MenuSelectField, ShellPathsField, ValueField } from './fields.tsx'
import { PluginCard } from './PluginCard.tsx'
import type { BashCardFace } from './bash-card-controller.ts'
import type { ShellPathSetting, ShellSyntax } from './card-form.ts'
import type {} from './slot-contract.ts'

const BUILTIN_SHELLS = ['bash', 'dash', 'zsh', 'fish', 'ash'] as const
const SHELL_SYNTAXES: readonly ShellSyntax[] = ['bash', 'dash', 'zsh', 'fish', 'ash', 'posix']

function parseShellPaths(text: string): ShellPathSetting[] {
  try {
    const parsed: unknown = JSON.parse(text) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((value): value is ShellPathSetting => {
      if (typeof value !== 'object' || value === null) return false
      const row = value as Record<string, unknown>
      return typeof row.path === 'string' && typeof row.syntax === 'string' && SHELL_SYNTAXES.includes(row.syntax as ShellSyntax)
    })
  } catch {
    return []
  }
}

/** Props the renderer binds for the shell card. */
export type BashCardProps =
  PropsRuntime<'settings.plugin.item'>
  & PropsLocale<'settings.plugins'>
  & InjectFace<BashCardFace>

/**
 * Render the shell card.
 * @param props - locale copy, the card snapshot, and its form actions.
 * @returns the card.
 */
export function BashCard(props: BashCardProps) {
  const { t } = props
  const state = props.useBashCard(snapshot => snapshot)
  const disabled = !state.writable
  const customShells = parseShellPaths(state.shellPaths.text)
  const shellValues = [...new Set([
    ...BUILTIN_SHELLS,
    ...customShells.map(shell => shell.path),
    state.defaultShell.text,
  ].filter(Boolean))]
  const shellOptions = shellValues.map(value => ({ value, label: value }))
  return (
    <PluginCard
      t={t}
      titleKey="bashTitle"
      descriptionKey="bashDescription"
      state={state}
      onSave={props.save}
      onDiscard={props.discard}
    >
      {state.shellSelection
        ? (
          <>
            <MenuSelectField
              id="plugin-config-bash-default-shell"
              label={t('bashDefaultShell')}
              hint={t('bashDefaultShellHint')}
              overriddenLabel={t('overridden')}
              resetLabel={t('reset')}
              invalidLabel={t('bashShellInvalid')}
              disabled={disabled}
              options={shellOptions}
              {...state.defaultShell}
              onEdit={(text) => { props.edit('defaultShell', text) }}
              onReset={() => { props.resetField('defaultShell') }}
            />
            <ShellPathsField
              id="plugin-config-bash-shell-paths"
              label={t('bashShellPaths')}
              hint={t('bashShellPathsHint')}
              overriddenLabel={t('overridden')}
              resetLabel={t('reset')}
              invalidLabel={t('bashShellInvalid')}
              disabled={disabled}
              placeholder={t('arrayValuePlaceholder')}
              removeLabel={value => `${t('removeArrayValue')}: ${value}`}
              options={SHELL_SYNTAXES.map(value => ({ value, label: value }))}
              {...state.shellPaths}
              onEdit={(text) => { props.edit('shellPaths', text) }}
              onReset={() => { props.resetField('shellPaths') }}
            />
          </>
        )
        : null}
      <ValueField
        id="plugin-config-bash-timeout"
        label={t('bashTimeoutMs')}
        hint={t('bashTimeoutMsHint')}
        overriddenLabel={t('overridden')}
        resetLabel={t('reset')}
        invalidLabel={t('invalidNumber')}
        numeric
        disabled={disabled}
        {...state.timeoutMs}
        onEdit={(text) => { props.edit('timeoutMs', text) }}
        onReset={() => { props.resetField('timeoutMs') }}
      />
      <ValueField
        id="plugin-config-bash-output"
        label={t('bashMaxOutputBytes')}
        hint={t('bashMaxOutputBytesHint')}
        overriddenLabel={t('overridden')}
        resetLabel={t('reset')}
        invalidLabel={t('invalidNumber')}
        numeric
        disabled={disabled}
        {...state.maxOutputBytes}
        onEdit={(text) => { props.edit('maxOutputBytes', text) }}
        onReset={() => { props.resetField('maxOutputBytes') }}
      />
    </PluginCard>
  )
}
