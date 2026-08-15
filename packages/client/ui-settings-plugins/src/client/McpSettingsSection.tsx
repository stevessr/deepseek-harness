/** Settings page for user-managed stdio and Streamable HTTP MCP servers. */

import { useState, type ReactNode } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { PluginsSettingsLocaleKey } from './locales.ts'
import type { McpServerDraft, McpServerPatch, McpSettingsFace } from './mcp-settings-controller.ts'
import css from './McpSettingsSection.module.css'

/** Props delivered by the settings slot runtime. */
export type McpSettingsSectionProps =
  PropsRuntime<'settings.section'>
  & PropsLocale<'settings.plugins'>
  & InjectFace<McpSettingsFace>

type Copy = (key: PluginsSettingsLocaleKey) => string

function setOptionalOAuthString(
  oauth: NonNullable<McpServerDraft['oauth']>,
  key: 'clientName' | 'clientId' | 'clientSecretEnv',
  value: string,
) {
  const next = { ...oauth }
  if (value === '') Reflect.deleteProperty(next, key)
  else next[key] = value
  return next
}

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

function OAuthEditor(props: {
  server: McpServerDraft
  disabled: boolean
  t: Copy
  edit: (patch: McpServerPatch) => void
}) {
  const oauth = props.server.oauth
  const enabled = oauth !== undefined
  return (
    <div className={css.advanced}>
      <p className={css.hint}>{props.t('mcpOAuthAutoDetect')}</p>
      <label className={css.checkbox}>
        <input
          type="checkbox"
          checked={enabled}
          disabled={props.disabled}
          onChange={(event) => {
            props.edit({ oauth: event.target.checked
              ? { redirectUrl: '', scopes: [] }
              : undefined, ...(event.target.checked ? { failOnStartupError: false } : {}) })
          }}
        />
        <span>{props.t('mcpEnableOAuth')}</span>
      </label>
      {oauth === undefined ? null : (
        <div className={css.grid}>
          <Field label={props.t('mcpRedirectUrl')}>
            <TextInput
              value={oauth.redirectUrl}
              disabled={props.disabled}
              onChange={(redirectUrl) => { props.edit({ oauth: { ...oauth, redirectUrl } }) }}
            />
          </Field>
          <Field label={props.t('mcpClientName')}>
            <TextInput
              value={oauth.clientName ?? ''}
              disabled={props.disabled}
              onChange={(clientName) => { props.edit({ oauth: setOptionalOAuthString(oauth, 'clientName', clientName) }) }}
            />
          </Field>
          <Field label={props.t('mcpClientId')}>
            <TextInput
              value={oauth.clientId ?? ''}
              disabled={props.disabled}
              onChange={(clientId) => { props.edit({ oauth: setOptionalOAuthString(oauth, 'clientId', clientId) }) }}
            />
          </Field>
          <Field label={props.t('mcpClientSecretEnv')}>
            <TextInput
              value={oauth.clientSecretEnv ?? ''}
              disabled={props.disabled}
              onChange={(clientSecretEnv) => { props.edit({ oauth: setOptionalOAuthString(oauth, 'clientSecretEnv', clientSecretEnv) }) }}
            />
          </Field>
          <Field label={props.t('mcpScopes')}>
            <ArrayInput
              values={oauth.scopes}
              disabled={props.disabled}
              placeholder={props.t('mcpArrayPlaceholder')}
              removeLabel={value => `${props.t('mcpRemoveValue')} ${value}`}
              onChange={(scopes) => { props.edit({ oauth: { ...oauth, scopes } }) }}
            />
          </Field>
        </div>
      )}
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
          <select
            className={css.select}
            value={server.transport}
            disabled={props.disabled}
            onChange={(event) => {
              const transport = event.target.value as McpServerDraft['transport']
              props.onEdit(transport === 'stdio'
                ? { transport, command: '', args: [], env: {}, cwd: '', url: undefined, headers: undefined, oauth: undefined }
                : { transport, url: '', headers: {}, command: undefined, args: undefined, env: undefined, cwd: undefined })
            }}
          >
            <option value="stdio">{t('mcpStdio')}</option>
            <option value="streamable-http">{t('mcpHttp')}</option>
          </select>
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
            <div className={css.fullWidth}>
              <OAuthEditor server={server} disabled={props.disabled} t={t} edit={props.onEdit} />
            </div>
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
            disabled={props.disabled || server.oauth !== undefined}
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

/** Render the custom MCP settings page. */
export function McpSettingsSection(props: McpSettingsSectionProps): ReactNode {
  const state = props.useMcpSettings(snapshot => snapshot)
  if (!state.available) return <p className={css.message}>{props.t('mcpUnavailable')}</p>
  const disabled = !state.writable || state.saving
  return (
    <div className={css.section}>
      <h2 className={css.title}>{props.t('mcpTitle')}</h2>
      <p className={css.intro}>{props.t('mcpIntro')}</p>
      {state.invalid ? <p className={css.error} role="status">{props.t('mcpInvalid')}</p> : null}
      {state.failed ? <p className={css.error} role="status">{props.t('mcpSaveFailed')}</p> : null}
      {!state.writable ? <p className={css.message} role="status">{props.t('readOnly')}</p> : null}
      {state.servers.length === 0 ? <p className={css.message}>{props.t('mcpEmpty')}</p> : (
        <ul className={css.cards}>
          {state.servers.map((server, index) => (
            <ServerCard
              key={`${server.serverName}-${index}`}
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
    </div>
  )
}
