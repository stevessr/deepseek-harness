/** MCP OAuth authorization and runtime-management card for the Plugins settings section. */

import { useState } from 'react'
import { writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from './slot-contract.ts'
import type { McpOAuthCardFace, McpOAuthServerState } from './mcp-oauth-card-controller.ts'
import css from './McpOAuthCard.module.css'

/** Props bound by the settings slot runtime. */
export type McpOAuthCardProps =
  PropsRuntime<'settings.plugin.item'>
  & PropsLocale<'settings.plugins'>
  & InjectFace<McpOAuthCardFace>

/** One OAuth-detected server's authorization and tool controls. */
function McpOAuthServer({ server, props }: { server: McpOAuthServerState; props: McpOAuthCardProps }) {
  const { t } = props
  const [copied, setCopied] = useState(false)
  const reconnecting = props.useMcpOAuthCard(state => state.reconnectingServer === server.serverName)
  const updatingTool = props.useMcpOAuthCard(state => state.updatingTool)
  const copyAuthorization = (): void => {
    if (server.authorizationUrl === undefined || copied) return
    void writeClipboard(server.authorizationUrl).then((accepted) => {
      if (!accepted) return
      setCopied(true)
      window.setTimeout(() => { setCopied(false) }, 1000)
    })
  }
  return (
    <section className={css.server}>
      <div className={css.serverHeader}>
        <strong>{server.serverName}</strong>
        <span className={server.authorized ? css.authorized : css.pending}>
          {server.authorized ? t('mcpOAuthAuthorized') : t('mcpOAuthPending')}
        </span>
      </div>
      {server.error ? <p className={css.error} role="status">{t('mcpOAuthFailed')}</p> : null}
      <div className={css.serverActions}>
        <button
          type="button"
          className={css.action}
          disabled={reconnecting}
          onClick={() => { props.reconnect(server.serverName) }}
        >
          {t('mcpOAuthReconnect')}
        </button>
        {server.authorizationUrl === undefined ? null : (
          <>
            <button
              type="button"
              className={css.action}
              onClick={() => { window.open(server.authorizationUrl, '_blank', 'noopener,noreferrer') }}
            >
              {t('mcpOAuthOpenAuthorization')}
            </button>
            <button type="button" className={css.action} onClick={copyAuthorization}>
              {copied ? t('mcpOAuthCopied') : t('mcpOAuthCopyAuthorization')}
            </button>
          </>
        )}
      </div>
      <details className={css.tools}>
        <summary>{t('mcpOAuthTools')}</summary>
        {server.tools.length === 0 ? <p className={css.message}>{t('mcpOAuthNoTools')}</p> : (
          <ul className={css.toolList}>
            {server.tools.map((tool) => {
              const updating = updatingTool?.serverName === server.serverName && updatingTool.toolName === tool.name
              return (
                <li className={css.tool} key={tool.name}>
                  <label className={css.toolLabel}>
                    <input
                      type="checkbox"
                      checked={tool.enabled}
                      disabled={updating}
                      aria-label={`${t('mcpOAuthToolEnabled')} ${tool.name}`}
                      onChange={(event) => { props.setToolEnabled(server.serverName, tool.name, event.target.checked) }}
                    />
                    <span className={css.toolName}>{tool.name}</span>
                  </label>
                  {tool.description === '' ? null : <span className={css.toolDescription}>{tool.description}</span>}
                </li>
              )
            })}
          </ul>
        )}
      </details>
    </section>
  )
}

/**
 * Render OAuth-detected MCP server status and process-local controls.
 * @param props - locale copy, status hook, and host actions.
 * @returns the card, or nothing when no OAuth-enabled MCP server exists.
 */
export function McpOAuthCard(props: McpOAuthCardProps) {
  const { t } = props
  const state = props.useMcpOAuthCard(snapshot => snapshot)
  // A background status failure must not occupy the plugin settings with an
  // empty OAuth card. Once a server has been observed, retain its controls and
  // show any subsequent status error beside them.
  if (state.servers.length === 0) return null
  return (
    <li className={css.card}>
      <div className={css.header}>
        <span className={css.name}>{t('mcpOAuthTitle')}</span>
        <button type="button" className={css.refresh} disabled={state.loading} onClick={props.refresh}>
          {t('mcpOAuthRefresh')}
        </button>
      </div>
      <div className={css.body}>
        {state.unavailable ? <p className={css.message} role="status">{t('mcpOAuthUnavailable')}</p> : null}
        {state.servers.map(server => <McpOAuthServer key={server.serverName} server={server} props={props} />)}
      </div>
    </li>
  )
}
