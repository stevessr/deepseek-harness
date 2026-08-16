/** Frame-wide banner that offers the authorization action while an MCP server waits for OAuth. */

import { IconWarningOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from './slot-contract.ts'
import type { McpOAuthCardFace } from './mcp-oauth-card-controller.ts'
import css from './McpOAuthBanner.module.css'

/** Props bound by the shell overlay runtime; the store and actions are the OAuth card's face. */
export type McpOAuthBannerProps =
  PropsRuntime<'shell.overlay'>
  & PropsLocale<'settings.plugins'>
  & InjectFace<McpOAuthCardFace>

/**
 * Render the frame-wide MCP OAuth authorization banner.
 *
 * Appears only while the host reports a server that needs authorization and
 * has produced a URL to open. The banner is the WebUI-wide counterpart of the
 * settings card: authorization is host-wide, so the action must be reachable
 * from every page, not only the settings tab the card lives in. It disappears
 * on its own once the next status read reports the server authorized.
 * @param props - locale copy plus the OAuth card's store face.
 * @returns the banner, or nothing when no server has a pending authorization URL.
 */
export function McpOAuthBanner(props: McpOAuthBannerProps) {
  const { t } = props
  const state = props.useMcpOAuthCard(snapshot => snapshot)
  const pending = state.servers.flatMap(server => server.oauth === false || server.authorized || server.authorizationUrl === undefined
    ? []
    : [{ serverName: server.serverName, authorizationUrl: server.authorizationUrl }])
  if (pending.length === 0) return null
  return (
    <div className={css.banner} role="status">
      {pending.map(server => (
        <div className={css.row} key={server.serverName}>
          <span className={css.icon} aria-hidden><IconWarningOutline16 size={16} /></span>
          <span className={css.text}>{t('mcpOAuthBannerText', { serverName: server.serverName })}</span>
          <button
            type="button"
            className={css.action}
            onClick={() => { window.open(server.authorizationUrl, '_blank', 'noopener,noreferrer') }}
          >
            {t('mcpOAuthOpenAuthorization')}
          </button>
        </div>
      ))}
    </div>
  )
}
