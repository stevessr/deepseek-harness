/** Settings page for per-skill injection and visibility management. */

import { useEffect, useState, type ReactNode } from 'react'
import type {
  SkillManagerEntry,
  SkillManagerMode,
  SkillManagerWorkspaceGroup,
} from '@deepseek-ai/dsh-api-remotes/client'
import { IconChevronDownOutline14, Menu } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { SkillsSettingsLocaleKey } from './locales.ts'
import type { SkillsSettingsFace } from './settings-controller.ts'
import css from './SkillsSettingsSection.module.css'

/** Props delivered by the settings slot runtime. */
export type SkillsSettingsSectionProps =
  PropsRuntime<'settings.section'>
  & PropsLocale<'settings.skills'>
  & InjectFace<SkillsSettingsFace>

const MODES: readonly SkillManagerMode[] = ['default', 'name', 'original', 'disabled', 'hidden']

type Copy = (key: SkillsSettingsLocaleKey) => string

function modeKey(mode: SkillManagerMode): SkillsSettingsLocaleKey {
  switch (mode) {
    case 'default': return 'modeDefault'
    case 'name': return 'modeName'
    case 'original': return 'modeOriginal'
    case 'disabled': return 'modeDisabled'
    case 'hidden': return 'modeHidden'
  }
}

function modeHint(mode: SkillManagerMode): SkillsSettingsLocaleKey {
  switch (mode) {
    case 'default': return 'modeDefaultHint'
    case 'name': return 'modeNameHint'
    case 'original': return 'modeOriginalHint'
    case 'disabled': return 'modeDisabledHint'
    case 'hidden': return 'modeHiddenHint'
  }
}

function ModeMenu(props: {
  entry: SkillManagerEntry
  mode: SkillManagerMode
  disabled: boolean
  t: Copy
  setMode: (id: string, mode: SkillManagerMode) => void
}) {
  const [open, setOpen] = useState(false)
  const selectedLabel = props.t(modeKey(props.mode))
  return (
    <Menu
      open={open}
      onClose={() => { setOpen(false) }}
      items={MODES.map(mode => ({ id: mode, label: props.t(modeKey(mode)) }))}
      selectedId={props.mode}
      onSelect={(value) => {
        const next = MODES.find(mode => mode === value)
        if (next === undefined) return
        setOpen(false)
        props.setMode(props.entry.id, next)
      }}
      align="start"
      portal
      className={css['modeMenu'] ?? ''}
      anchor={(
        <button
          type="button"
          className={css['select']}
          aria-label={`${props.entry.name}: ${selectedLabel}`}
          aria-haspopup="menu"
          aria-expanded={open}
          disabled={props.disabled}
          onClick={() => { setOpen(value => !value) }}
        >
          <span className={css['selectValue']}>{selectedLabel}</span>
          <IconChevronDownOutline14 className={css['selectChevron']} />
        </button>
      )}
    />
  )
}

function SkillRow(props: {
  entry: SkillManagerEntry
  mode: SkillManagerMode
  disabled: boolean
  t: Copy
  setMode: (id: string, mode: SkillManagerMode) => void
}) {
  const { entry, mode, disabled, t, setMode } = props
  return (
    <li className={css.row} data-skill-entry={entry.name} data-location={entry.location} data-mode={mode}>
      <div className={css.identity}>
        <strong className={css.name}>{entry.name}</strong>
        {entry.description.length > 0 ? <p className={css.description}>{entry.description}</p> : null}
        <code className={css.path}>{entry.path}</code>
        <span className={css.badges}>
          <span className={css.badge} data-invocable={entry.invocation.modelInvocable ? 'true' : 'false'}>
            {t('modelBadge')}
          </span>
          <span className={css.badge} data-invocable={entry.invocation.userInvocable ? 'true' : 'false'}>
            {t('userBadge')}
          </span>
        </span>
      </div>
      <label className={css.mode}>
        <span>{t('modeLabel')}</span>
        <ModeMenu entry={entry} mode={mode} disabled={disabled} t={t} setMode={setMode} />
        <span className={css.modeHint}>{t(modeHint(mode))}</span>
      </label>
    </li>
  )
}

function Group(props: {
  title: string
  entries: readonly SkillManagerEntry[]
  modes: Record<string, SkillManagerMode>
  disabled: boolean
  t: Copy
  setMode: (id: string, mode: SkillManagerMode) => void
}) {
  if (props.entries.length === 0) {
    return (
      <section className={css.group} data-skill-group="empty">
        <h3 className={css.groupTitle}>{props.title}</h3>
        <p className={css.empty}>{props.t('emptyGroup')}</p>
      </section>
    )
  }
  return (
    <section className={css.group}>
      <h3 className={css.groupTitle}>{props.title}</h3>
      <ul className={css.rows}>
        {props.entries.map(entry => (
          <SkillRow
            key={entry.id}
            entry={entry}
            mode={props.modes[entry.id] ?? 'original'}
            disabled={props.disabled}
            t={props.t}
            setMode={props.setMode}
          />
        ))}
      </ul>
    </section>
  )
}

function WorkspaceGroup(props: {
  workspace: SkillManagerWorkspaceGroup
  modes: Record<string, SkillManagerMode>
  disabled: boolean
  t: Copy
  setMode: (id: string, mode: SkillManagerMode) => void
}) {
  const { workspace, ...rest } = props
  return (
    <section className={css.workspace} data-workspace-id={workspace.workspaceId} data-skill-group="workspace">
      <h3 className={css.groupTitle}>
        <span>{workspace.title}</span>
        <code className={css.workspacePath}>{workspace.path}</code>
      </h3>
      {workspace.skills.length === 0 ? <p className={css.empty}>{rest.t('emptyGroup')}</p> : (
        <ul className={css.rows}>
          {workspace.skills.map(entry => (
            <SkillRow
              key={entry.id}
              entry={entry}
              mode={rest.modes[entry.id] ?? 'original'}
              disabled={rest.disabled}
              t={rest.t}
              setMode={rest.setMode}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

/** Render the grouped Skills management page. */
export function SkillsSettingsSection(props: SkillsSettingsSectionProps): ReactNode {
  const state = props.useSkillSettings(snapshot => snapshot)
  useEffect(() => {
    // The inventory mirrors skills on disk, which can change while this
    // section is unmounted; re-read it on every visit.
    props.load()
  }, [props.load])
  if (!state.available) return <p className={css.message}>{props.t('unavailable')}</p>
  const disabled = !state.writable || state.saving
  return (
    <div className={css.section} aria-busy={state.inventory.status === 'loading' || state.saving}>
      <div className={css.header}>
        <h2 className={css.title}>{props.t('title')}</h2>
        {state.inventory.status === 'ready' ? (
          <button type="button" className={css.refresh} onClick={props.load} disabled={state.saving}>
            {props.t('refresh')}
          </button>
        ) : null}
      </div>
      <p className={css.intro}>{props.t('intro')}</p>
      {!state.writable ? <p className={css.message} role="status">{props.t('readOnly')}</p> : null}
      {state.failed ? <p className={css.error} role="status">{props.t('saveFailed')}</p> : null}
      {state.saving ? <p className={css.message} role="status">{props.t('saving')}</p> : null}
      {state.inventory.status === 'loading' ? <p className={css.message}>{props.t('loading')}</p> : null}
      {state.inventory.status === 'error' ? (
        <div className={css.failure}>
          <p role="alert">{props.t('loadError')}</p>
          <button type="button" className={css.retry} onClick={props.load}>{props.t('retry')}</button>
        </div>
      ) : null}
      {state.inventory.status === 'ready' ? (
        <div className={css.groups}>
          <Group
            title={props.t('systemGroup')}
            entries={state.inventory.value.system}
            modes={state.modes}
            disabled={disabled}
            t={props.t}
            setMode={props.setMode}
          />
          <Group
            title={props.t('userGroup')}
            entries={state.inventory.value.user}
            modes={state.modes}
            disabled={disabled}
            t={props.t}
            setMode={props.setMode}
          />
          {state.inventory.value.workspaces.length === 0 ? (
            <section className={css.group} data-skill-group="empty">
              <h3 className={css.groupTitle}>{props.t('workspaceGroup')}</h3>
              <p className={css.empty}>{props.t('emptyGroup')}</p>
            </section>
          ) : null}
          {state.inventory.value.workspaces.map(workspace => (
            <WorkspaceGroup
              key={workspace.workspaceId}
              workspace={workspace}
              modes={state.modes}
              disabled={disabled}
              t={props.t}
              setMode={props.setMode}
            />
          ))}
          {state.inventory.value.system.length === 0
            && state.inventory.value.user.length === 0
            && state.inventory.value.workspaces.length === 0
            ? <p className={css.empty}>{props.t('empty')}</p>
            : null}
          {state.inventory.value.orphaned.length > 0 ? (
            <section className={css.orphans} data-skill-group="orphaned">
              <h3 className={css.groupTitle}>{props.t('orphanedGroup')}</h3>
              <p className={css.intro}>{props.t('orphanedIntro')}</p>
              <ul className={css.rows}>
                {state.inventory.value.orphaned.map(orphan => (
                  <li key={orphan.id} className={css.orphanRow} data-orphan-id={orphan.id}>
                    <code className={css.path}>{orphan.id}</code>
                    <span className={css.orphanMode}>{props.t(modeKey(orphan.mode))}</span>
                  </li>
                ))}
              </ul>
              <div className={css.orphanActions}>
                <button
                  type="button"
                  className={css.cleanOrphans}
                  onClick={props.clearOrphans}
                  disabled={disabled || state.clearing}
                >
                  {props.t('cleanOrphans')}
                </button>
                {state.clearing ? <p className={css.message} role="status">{props.t('cleaning')}</p> : null}
                {state.clearFailed ? <p className={css.error} role="status">{props.t('cleanFailed')}</p> : null}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
