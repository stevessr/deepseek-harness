# Agent Note: WebUI announces MCP OAuth authorization requirements

Status: implemented

English | [中文](2026-08-15-webui-oauth-notifications.zh.md)

## Problem

Automatic MCP OAuth discovery happens in the Host, so a user can miss the transition unless the browser observes it independently of the current page. The browser needs a frame-wide authorization surface without making a pending discovery or status request delay the Web UI.

## Decision

The layout plugin owns a process-local `ctx.notifications` queue. It exposes immutable snapshots, subscriptions, severity tiers, and dismissal; AppFrame drains one item at a time through the shared Toast atom, so queued messages remain readable and use the shell's fixed banner placement. Producers pass already-localized text and never put credentials or authorization codes in the queue.

`McpOAuthCardController` owns sanitized OAuth status polling while the browser plugin is active. Its constructor performs no request; the settings plugin starts the first poll from a zero-delay timer after its own registration has completed, so OAuth status cannot delay Settings or the rest of the Web UI. Once the Host reports a server whose authorization URL is ready, the controller raises a warning notification; it de-duplicates repeated polls, clears the latch after a server becomes authorized or the endpoint becomes unavailable, and re-arms if authorization is required again. A later endpoint failure retains already-observed cards so their reconnect and tool controls remain usable.

One controller drives two surfaces. The frame-wide banner is a `shell.overlay` entry that renders while any server has a pending authorization URL and offers the one button that matters everywhere — open the verification URL — so authorization is reachable from every page, not only Settings. The MCP page's Management subtab keeps the full management set for every live MCP server: refresh status, request a manual reconnect, and enable or disable tools from the server's latest successful synchronization. OAuth-enabled servers additionally expose OAuth 2.0 login, logout, and pending verification-link controls. The Plugin configuration tab contains no MCP OAuth card. The browser never submits an authorization code: the loopback callback completes the exchange in the Host. Tool selection is process-local and is cleared with the connection lifecycle.

## Alternatives considered

- **Render the notice only inside `McpOAuthCard`** — rejected because the card is not mounted outside the Settings page.
- **Use a session composer notice** — rejected because OAuth authorization is host-wide and must not depend on a selected conversation.
- **Add a new WebSocket event before the notification surface exists** — rejected because the existing sanitized status endpoint already carries the required state; short polling keeps the feature deployable without a new wire event.

## Consequences

OAuth requirements are visible from Chat and other shell pages: the banner shows an authorize button as long as a server has a pending verification URL and disappears by itself once the next status read reports the server authorized, while the MCP Management subtab manages every live MCP server's connection and tools, with OAuth authorization controls where applicable. The browser performs one lightweight status request every 2.5 seconds after the deferred initial poll; teardown cancels the timer and ignores in-flight settlements. Notification and banner text follow the active locale because the settings plugin resolves them through its own namespace.

## Testing

Layout tests cover queue snapshots, dismissal, and AppFrame Toast rendering. MCP controller tests cover deferred initial polling, one-time announcements only for servers with a ready URL, stale-read rejection, retained cards after an unavailable response, login, logout, reconnect, tool actions, and timer teardown. The settings section suite covers the banner (hidden without a pending URL, one button per pending server, disappearing after authorization), standard MCP management status, and the MCP Management subtab. Focused typecheck passes for the settings project.
