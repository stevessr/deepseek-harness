# Agent Note: WebUI announces MCP OAuth authorization requirements

Status: implemented

English | [中文](2026-08-15-webui-oauth-notifications.zh.md)

## Problem

Automatic MCP OAuth discovery happened in the Host, but a user could miss the transition because the OAuth card lives under Settings and was only refreshed while that surface was open. The browser needed a frame-wide notification that did not depend on the current page.

## Decision

The layout plugin owns a process-local `ctx.notifications` queue. It exposes immutable snapshots, subscriptions, severity tiers, and dismissal; AppFrame drains one item at a time through the shared Toast atom, so queued messages remain readable and use the shell's fixed banner placement. Producers pass already-localized text and never put credentials or authorization codes in the queue.

The MCP settings controller polls the sanitized OAuth status endpoint while the browser plugin is active. The first unauthorized server reported by the Host raises a warning notification; the controller de-duplicates repeated polls, clears the latch after a server becomes authorized or the endpoint becomes unavailable, and re-arms if authorization is required again. The notification names the server and tells the user to open the MCP OAuth card.

## Alternatives considered

- **Render the notice only inside `McpOAuthCard`** — rejected because the card is not mounted outside the Settings page.
- **Use a session composer notice** — rejected because OAuth authorization is host-wide and must not depend on a selected conversation.
- **Add a new WebSocket event before the notification surface exists** — rejected because the existing sanitized status endpoint already carries the required state; short polling keeps the feature deployable without a new wire event.

## Consequences

OAuth requirements are visible from Chat and other shell pages, while the settings card remains the place to open the authorization URL or submit a callback code. The browser performs one lightweight status request every 2.5 seconds while the settings plugin is mounted; teardown cancels the timer and ignores in-flight settlements. Notification text follows the active locale because the settings plugin resolves it before enqueueing.

## Testing

Layout tests cover queue snapshots, dismissal, and AppFrame Toast rendering. MCP controller tests cover one-time announcements, de-duplication, and re-arming after authorization. The settings apply and section suites continue to cover the assembled card and service injection path. Focused typecheck passes for the layout and settings projects.
