/** MCP settings page for user-managed servers and runtime management. */

import { useId, useRef, useState, type ReactNode } from 'react'
import { IconChevronDownOutline14, Menu } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { PluginsSettingsLocaleKey } from './locales.ts'
import type { McpServerDraft, McpServerPatch, McpSettingsFace } from './mcp-settings-controller.ts'
import { McpOAuthCard } from './McpOAuthCard.tsx'
import type { McpOAuthCardFace } from './mcp-oauth-card-controller.ts'
import css from './McpSettingsSection.module.css'

/** Props delivered by the settings slot runtime. */
type McpSettingsSectionInjected =
  Omit<McpSettingsFace, 'hooks'>
  & Omit<McpOAuthCardFace, 'hooks'>
  & { hooks: McpSettingsFace['hooks'] & McpOAuthCardFace['hooks'] }

export type McpSettingsSectionProps =
  PropsRuntime<'settings.section'>
  & PropsLocale<'settings.plugins'>
  & InjectFace<McpSettingsSectionInjected>

type Copy = (key: PluginsSettingsLocaleKey) => string

function Field(props: {
  label: string
  hint?: string
  children: ReactNode
}) {
  return (
    <label className={css.field}>
      <span className={css.label}>{props.label}</span>
      {props.children}
      {props.hint === undefined ? null : <span className={css.hint}>{props.hint}</span>}
    </label>
  )
}

function TextInput(props: {
  value: string
  disabled: boolean
  placeholder?: string
  invalid?: boolean
  onChange: (value: string) => void
}) {
  return (
    <input
      className={props.invalid === true ? css.inputInvalid : css.input}
      type="text"
      value={props.value}
      placeholder={props.placeholder ?? ''}
      disabled={props.disabled}
      aria-invalid={props.invalid === true ? true : undefined}
      onChange={(event) => { props.onChange(event.target.value) }}
    />
  )
}

function TransportMenu(props: {
  label: string
  value: McpServerDraft['transport']
  disabled: boolean
  t: Copy
  onSelect: (transport: McpServerDraft['transport']) => void
}) {
  const [open, setOpen] = useState(false)
  const items = [
    { id: 'stdio', label: props.t('mcpStdio') },
    { id: 'streamable-http', label: props.t('mcpHttp') },
  ] as const
  const selected = items.find(item => item.id === props.value)
  return (
    <Menu
      open={open}
      onClose={() => { setOpen(false) }}
      items={items}
      selectedId={props.value}
      onSelect={(value) => {
        setOpen(false)
        if (value !== 'stdio' && value !== 'streamable-http') return
        props.onSelect(value)
      }}
      align="start"
      portal
      className={css['selectMenu'] ?? ''}
      anchor={(
        <button
          type="button"
          className={css['selectTrigger']}
          aria-label={props.label}
          aria-haspopup="menu"
          aria-expanded={open}
          disabled={props.disabled}
          onClick={() => { setOpen(value => !value) }}
        >
          <span className={css['selectValue']}>{selected?.label ?? props.value}</span>
          <IconChevronDownOutline14 className={css['selectChevron']} />
        </button>
      )}
    />
  )
}

function NumberInput(props: {
  value: number
  min: number
  max: number
  step?: number
  disabled: boolean
  onChange: (value: number) => void
}) {
  return (
    <input
      className={css.input}
      type="number"
      value={String(props.value)}
      min={props.min}
      max={props.max}
      step={props.step ?? 1}
      disabled={props.disabled}
      onChange={(event) => { props.onChange(Number(event.target.value)) }}
    />
  )
}

function ArrayInput(props: {
  values: readonly string[]
  disabled: boolean
  placeholder: string
  removeLabel: (value: string) => string
  onChange: (values: string[]) => void
}) {
  const [draft, setDraft] = useState('')
  const add = (): void => {
    const value = draft.trim()
    if (value === '' || props.values.includes(value)) return
    props.onChange([...props.values, value])
    setDraft('')
  }
  return (
    <div className={css.arrayField}>
      <div className={css.arrayValues}>
        {props.values.map(value => (
          <span className={css.arrayValue} key={value}>
            <span>{value}</span>
            <button
              type="button"
              className={css.arrayRemove}
              aria-label={props.removeLabel(value)}
              disabled={props.disabled}
              onClick={() => { props.onChange(props.values.filter(item => item !== value)) }}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      <input
        className={css.input}
        type="text"
        value={draft}
        placeholder={props.placeholder}
        disabled={props.disabled}
        onChange={(event) => { setDraft(event.target.value) }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ',') return
          event.preventDefault()
          add()
        }}
        onBlur={add}
      />
    </div>
  )
}

function KeyValueInput(props: {
  values: Readonly<Record<string, string>>
  disabled: boolean
  keyPlaceholder: string
  valuePlaceholder: string
  addLabel: string
  removeLabel: (key: string) => string
  onChange: (values: Record<string, string>) => void
}) {
  const entries = Object.entries(props.values)
  const setEntry = (index: number, key: string, value: string): void => {
    const next = [...entries]
    const previous = next[index]
    if (previous === undefined) return
    next[index] = [key, value]
    props.onChange(Object.fromEntries(next.filter(([name]) => name.trim() !== '')))
  }
  return (
    <div className={css.keyValues}>
      {entries.map(([key, value], index) => (
        <div className={css.keyValueRow} key={`${key}-${index}`}>
          <input
            className={css.input}
            type="text"
            value={key}
            placeholder={props.keyPlaceholder}
            disabled={props.disabled}
            onChange={(event) => { setEntry(index, event.target.value, value) }}
          />
          <input
            className={css.input}
            type="text"
            value={value}
            placeholder={props.valuePlaceholder}
            disabled={props.disabled}
            onChange={(event) => { setEntry(index, key, event.target.value) }}
          />
          <button
            type="button"
            className={css.removeButton}
            aria-label={props.removeLabel(key)}
            disabled={props.disabled}
            onClick={() => {
              const next = { ...props.values }
              Reflect.deleteProperty(next, key)
              props.onChange(next)
            }}
          >
            ×
          </button>
        </div>
      ))}
      <button
        type="button"
        className={css.secondaryButton}
        disabled={props.disabled}
        onClick={() => {
          const key = `KEY_${String(entries.length + 1)}`
          props.onChange({ ...props.values, [key]: '' })
        }}
      >
        {props.addLabel}
      </button>
    </div>
  )
}

function ServerCard(props: {
  server: McpServerDraft
  disabled: boolean
  invalid: boolean
  t: Copy
  onEdit: (patch: McpServerPatch) => void
  onRemove: () => void
}) {
  const { server, t } = props
  return (
    <li className={css.card}>
      <div className={css.cardHeader}>
        <strong>{server.serverName || t('mcpUnnamed')}</strong>
        <button type="button" className={css.dangerButton} disabled={props.disabled} onClick={props.onRemove}>
          {t('mcpDelete')}
        </button>
      </div>
      <div className={css.grid}>
        <Field label={t('mcpServerName')}>
          <TextInput
            value={server.serverName}
            disabled={props.disabled}
            invalid={props.invalid && server.serverName.length === 0}
            onChange={(serverName) => { props.onEdit({ serverName }) }}
          />
        </Field>
        <Field label={t('mcpTransport')}>
          <TransportMenu
            label={t('mcpTransport')}
            value={server.transport}
            disabled={props.disabled}
            t={t}
            onSelect={(transport) => {
              props.onEdit(transport === 'stdio'
                ? { transport, command: '', args: [], env: {}, cwd: '', url: undefined, headers: undefined }
                : { transport, url: '', headers: {}, command: undefined, args: undefined, env: undefined, cwd: undefined })
            }}
          />
        </Field>
        {server.transport === 'stdio' ? (
          <>
            <Field label={t('mcpCommand')}>
              <TextInput
                value={server.command ?? ''}
                disabled={props.disabled}
                onChange={(command) => { props.onEdit({ command }) }}
              />
            </Field>
            <Field label={t('mcpArguments')}>
              <ArrayInput
                values={server.args ?? []}
                disabled={props.disabled}
                placeholder={t('mcpArrayPlaceholder')}
                removeLabel={value => `${t('mcpRemoveValue')} ${value}`}
                onChange={(args) => { props.onEdit({ args }) }}
              />
            </Field>
            <Field label={t('mcpEnvironment')}>
              <KeyValueInput
                values={server.env ?? {}}
                disabled={props.disabled}
                keyPlaceholder={t('mcpKeyPlaceholder')}
                valuePlaceholder={t('mcpValuePlaceholder')}
                addLabel={t('mcpAddKeyValue')}
                removeLabel={key => `${t('mcpRemoveValue')} ${key}`}
                onChange={(env) => { props.onEdit({ env }) }}
              />
            </Field>
            <Field label={t('mcpWorkingDirectory')}>
              <TextInput
                value={server.cwd ?? ''}
                disabled={props.disabled}
                onChange={(cwd) => { props.onEdit({ cwd }) }}
              />
            </Field>
          </>
        ) : (
          <>
            <Field label={t('mcpUrl')}>
              <TextInput
                value={server.url ?? ''}
                disabled={props.disabled}
                onChange={(url) => { props.onEdit({ url }) }}
              />
            </Field>
            <Field label={t('mcpHeaders')}>
              <KeyValueInput
                values={server.headers ?? {}}
                disabled={props.disabled}
                keyPlaceholder={t('mcpKeyPlaceholder')}
                valuePlaceholder={t('mcpValuePlaceholder')}
                addLabel={t('mcpAddKeyValue')}
                removeLabel={key => `${t('mcpRemoveValue')} ${key}`}
                onChange={(headers) => { props.onEdit({ headers }) }}
              />
            </Field>
          </>
        )}
        <Field label={t('mcpTimeout')}>
          <NumberInput
            value={server.toolCallTimeoutMs}
            min={1}
            max={2_147_483_647}
            disabled={props.disabled}
            onChange={(toolCallTimeoutMs) => { props.onEdit({ toolCallTimeoutMs }) }}
          />
        </Field>
        <label className={css.checkbox}>
          <input
            type="checkbox"
            checked={server.failOnStartupError}
            disabled={props.disabled}
            onChange={(event) => { props.onEdit({ failOnStartupError: event.target.checked }) }}
          />
          <span>{t('mcpFailOnStartup')}</span>
        </label>
      </div>
      <details className={css.details}>
        <summary>{t('mcpReconnect')}</summary>
        <div className={css.grid}>
          <label className={css.checkbox}>
            <input
              type="checkbox"
              checked={server.reconnect.enabled}
              disabled={props.disabled}
              onChange={(event) => { props.onEdit({ reconnect: { ...server.reconnect, enabled: event.target.checked } }) }}
            />
            <span>{t('mcpReconnectEnabled')}</span>
          </label>
          <Field label={t('mcpInitialDelay')}>
            <NumberInput
              value={server.reconnect.initialDelayMs}
              min={1}
              max={2_147_483_647}
              disabled={props.disabled}
              onChange={(initialDelayMs) => { props.onEdit({ reconnect: { ...server.reconnect, initialDelayMs } }) }}
            />
          </Field>
          <Field label={t('mcpMaxDelay')}>
            <NumberInput
              value={server.reconnect.maxDelayMs}
              min={1}
              max={2_147_483_647}
              disabled={props.disabled}
              onChange={(maxDelayMs) => { props.onEdit({ reconnect: { ...server.reconnect, maxDelayMs } }) }}
            />
          </Field>
          <Field label={t('mcpMaxAttempts')}>
            <NumberInput
              value={server.reconnect.maxAttempts}
              min={1}
              max={Number.MAX_SAFE_INTEGER}
              disabled={props.disabled}
              onChange={(maxAttempts) => { props.onEdit({ reconnect: { ...server.reconnect, maxAttempts } }) }}
            />
          </Field>
        </div>
      </details>
    </li>
  )
}

function McpConfigPanel(props: McpSettingsSectionProps): ReactNode {
  const state = props.useMcpSettings(snapshot => snapshot)
  if (!state.available) return <p className={css.message}>{props.t('mcpUnavailable')}</p>
  const disabled = !state.writable || state.saving
  return (
    <>
      {state.invalid ? <p className={css.error} role="status">{props.t('mcpInvalid')}</p> : null}
      {state.failed ? <p className={css.error} role="status">{props.t('mcpSaveFailed')}</p> : null}
      {!state.writable ? <p className={css.message} role="status">{props.t('readOnly')}</p> : null}
      {state.servers.length === 0 ? <p className={css.message}>{props.t('mcpEmpty')}</p> : (
        <ul className={css.cards}>
          {state.servers.map((server, index) => (
            <ServerCard
              key={`${server.serverName}-${String(index)}`}
              server={server}
              disabled={disabled}
              invalid={state.invalid}
              t={props.t}
              onEdit={(patch) => { props.edit(index, patch) }}
              onRemove={() => { props.remove(index) }}
            />
          ))}
        </ul>
      )}
      <div className={css.actions}>
        <button type="button" className={css.secondaryButton} disabled={disabled} onClick={() => { props.add('stdio') }}>
          {props.t('mcpAddStdio')}
        </button>
        <button type="button" className={css.secondaryButton} disabled={disabled} onClick={() => { props.add('streamable-http') }}>
          {props.t('mcpAddHttp')}
        </button>
        <span className={css.spacer} />
        <button type="button" className={css.secondaryButton} disabled={!state.dirty || state.saving} onClick={props.discard}>
          {props.t('discard')}
        </button>
        <button type="button" className={css.primaryButton} disabled={!state.dirty || state.invalid || state.saving || !state.writable} onClick={props.save}>
          {props.t(state.saving ? 'saving' : 'save')}
        </button>
      </div>
    </>
  )
}

/** Render the MCP configuration and management subtabs. */
export function McpSettingsSection(props: McpSettingsSectionProps): ReactNode {
  const tabsId = useId()
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const [activeTab, setActiveTab] = useState<'config' | 'management'>('config')
  const tabs = [
    { id: 'config' as const, label: props.t('mcpConfigTab') },
    { id: 'management' as const, label: props.t('mcpManagementTab') },
  ]
  return (
    <div className={css.section}>
      <h2 className={css.title}>{props.t('mcpTitle')}</h2>
      <p className={css.intro}>{props.t('mcpIntro')}</p>
      <div className={css.tabs} role="tablist" aria-label={props.t('mcpTabs')}>
        {tabs.map((tab, index) => {
          const selected = tab.id === activeTab
          return (
            <button
              key={tab.id}
              ref={(element) => { tabRefs.current[index] = element }}
              id={`${tabsId}-tab-${tab.id}`}
              type="button"
              role="tab"
              className={css.tab}
              aria-selected={selected}
              aria-controls={`${tabsId}-panel-${tab.id}`}
              data-active={selected ? 'true' : undefined}
              tabIndex={selected ? 0 : -1}
              onClick={() => { setActiveTab(tab.id) }}
              onKeyDown={(event) => {
                let nextIndex: number
                switch (event.key) {
                  case 'ArrowRight': nextIndex = (index + 1) % tabs.length; break
                  case 'ArrowLeft': nextIndex = (index - 1 + tabs.length) % tabs.length; break
                  case 'Home': nextIndex = 0; break
                  case 'End': nextIndex = tabs.length - 1; break
                  default: return
                }
                event.preventDefault()
                const nextTab = tabs[nextIndex]
                const nextButton = tabRefs.current[nextIndex]
                if (nextTab === undefined || nextButton === null || nextButton === undefined) return
                setActiveTab(nextTab.id)
                nextButton.focus()
              }}
            >
              {tab.label}
            </button>
          )
        })}
      </div>
      <div
        id={`${tabsId}-panel-${activeTab}`}
        className={css.panel}
        role="tabpanel"
        aria-labelledby={`${tabsId}-tab-${activeTab}`}
      >
        {activeTab === 'config' ? <McpConfigPanel {...props} /> : <McpOAuthCard {...props} />}
      </div>
    </div>
  )
}
