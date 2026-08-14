/** MCP OAuth authorization card for the Plugins settings section. */

import { useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from './slot-contract.ts'
import type { McpOAuthCardFace } from './mcp-oauth-card-controller.ts'
import css from './McpOAuthCard.module.css'

/** Props bound by the settings slot runtime. */
export type McpOAuthCardProps =
  PropsRuntime<'settings.plugin.item'>
  & PropsLocale<'settings.plugins'>
  & InjectFace<McpOAuthCardFace>

/**
 * Render OAuth-enabled MCP server status and the explicit callback-code action.
 * @param props - locale copy, status hook, and host actions.
 * @returns the card, or nothing when no OAuth-enabled MCP server exists.
 */
export function McpOAuthCard(props: McpOAuthCardProps) {
  const { t } = props
  const state = props.useMcpOAuthCard(snapshot => snapshot)
  const [codes, setCodes] = useState<Record<string, string>>({})
  if (!state.loading && !state.unavailable && state.servers.length === 0) return null
  return (
    <li className={css.card}>
      <div className={css.header}>
        <span className={css.headText}>
          <span className={css.name}>{t('mcpOAuthTitle')}</span>
          <span className={css.description}>{t('mcpOAuthDescription')}</span>
        </span>
        <button type="button" className={css.refresh} onClick={props.refresh}>{t('mcpOAuthRefresh')}</button>
      </div>
      <div className={css.body}>
        {state.loading ? <p className={css.message}>{t('mcpOAuthRefresh')}…</p> : null}
        {state.unavailable ? <p className={css.message} role="status">{t('mcpOAuthUnavailable')}</p> : null}
        {state.servers.map((server) => {
          const code = codes[server.serverName] ?? ''
          const busy = state.completingServer === server.serverName
          const oauthState = server.authorizationUrl === undefined
            ? ''
            : new URL(server.authorizationUrl).searchParams.get('state') ?? ''
          return (
            <section className={css.server} key={server.serverName}>
              <div className={css.serverHeader}>
                <strong>{server.serverName}</strong>
                <span className={server.authorized ? css.authorized : css.pending}>
                  {server.authorized ? t('mcpOAuthAuthorized') : t('mcpOAuthPending')}
                </span>
              </div>
              {server.error ? <p className={css.error} role="status">{t('mcpOAuthFailed')}</p> : null}
              {server.authorizationUrl ? (
                <button
                  type="button"
                  className={css.authorize}
                  onClick={() => { window.open(server.authorizationUrl, '_blank', 'noopener,noreferrer') }}
                >
                  {t('mcpOAuthAuthorize')}
                </button>
              ) : null}
              {!server.authorized ? (
                <form
                  className={css.form}
                  onSubmit={(event) => {
                    event.preventDefault()
                    if (code.length === 0 || oauthState.length === 0 || busy) return
                    setCodes(previous => ({ ...previous, [server.serverName]: '' }))
                    props.complete(server.serverName, code, oauthState)
                  }}
                >
                  <label className={css.label} htmlFor={`mcp-oauth-code-${server.serverName}`}>
                    {t('mcpOAuthCode')}
                  </label>
                  <input
                    id={`mcp-oauth-code-${server.serverName}`}
                    className={css.input}
                    type="text"
                    autoComplete="off"
                    value={code}
                    onChange={(event) => { setCodes(previous => ({ ...previous, [server.serverName]: event.target.value })) }}
                    disabled={busy}
                  />
                  <button type="submit" className={css.complete} disabled={busy || code.length === 0 || oauthState.length === 0}>
                    {t('mcpOAuthComplete')}
                  </button>
                </form>
              ) : null}
            </section>
          )
        })}
      </div>
    </li>
  )
}
