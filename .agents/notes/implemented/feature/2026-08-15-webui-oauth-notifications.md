# Agent Note: WebUI announces MCP OAuth authorization requirements

Status: implemented

English | [中文](2026-08-15-webui-oauth-notifications.zh.md)

## Problem

Automatic MCP OAuth discovery happens in the Host, so a user can miss the transition unless the browser observes it independently of the current page. The browser needs a frame-wide notification and an OAuth card without making a pending discovery or status request delay the Web UI.

## Decision

The layout plugin owns a process-local `ctx.notifications` queue. It exposes immutable snapshots, subscriptions, severity tiers, and dismissal; AppFrame drains one item at a time through the shared Toast atom, so queued messages remain readable and use the shell's fixed banner placement. Producers pass already-localized text and never put credentials or authorization codes in the queue.

`McpOAuthCardController` owns sanitized OAuth status polling while the browser plugin is active. Its constructor performs no request; the settings plugin starts the first poll from a zero-delay timer after its own registration has completed, so OAuth status cannot delay Settings or the rest of the Web UI. The first unauthorized server reported by the Host raises a warning notification; the controller de-duplicates repeated polls, clears the latch after a server becomes authorized or the endpoint becomes unavailable, and re-arms if authorization is required again. A later endpoint failure retains already-observed cards so their reconnect and tool controls remain usable.

The card appears only for a Host-reported OAuth server. It opens or copies the pending verification URL, requests a manual reconnect, and enables or disables tools from the server's latest successful synchronization. The browser never submits an authorization code: the loopback callback completes the exchange in the Host. Tool selection is process-local and is cleared with the connection lifecycle.

## Alternatives considered

- **Render the notice only inside `McpOAuthCard`** — rejected because the card is not mounted outside the Settings page.
- **Use a session composer notice** — rejected because OAuth authorization is host-wide and must not depend on a selected conversation.
- **Add a new WebSocket event before the notification surface exists** — rejected because the existing sanitized status endpoint already carries the required state; short polling keeps the feature deployable without a new wire event.

## Consequences

OAuth requirements are visible from Chat and other shell pages, while the Plugin configuration card is the place to open or copy the authorization URL and manage an OAuth server's connection and tools. The browser performs one lightweight status request every 2.5 seconds after the deferred initial poll; teardown cancels the timer and ignores in-flight settlements. Notification text follows the active locale because the settings plugin resolves it before enqueueing.

## Testing

Layout tests cover queue snapshots, dismissal, and AppFrame Toast rendering. MCP controller tests cover deferred initial polling, one-time announcements, stale-read rejection, retained cards after an unavailable response, reconnect and tool actions, and timer teardown. The settings section suite covers the assembled controls and the absence of OAuth override and authorization-code fields. Focused typecheck passes for the settings project.
