# Agent Note: MCP OAuth is detected from Streamable HTTP challenges

Status: implemented

English | [中文](2026-08-15-mcp-oauth-auto-detection.zh.md)

## Problem

The MCP settings page previously required users to know that a remote Streamable HTTP server used OAuth before they could enable the OAuth controls. That made a standards-compliant server look like an ordinary connection until the user manually supplied a redirect URL, and it caused the first authentication challenge to be treated as an ordinary connection failure.

## Decision

WebServer-backed Streamable HTTP connections always receive an MCP SDK OAuth provider whose live exchange state remains process-local. Without a saved OAuth record, the provider sends the initial request without a token; the SDK begins RFC 9728 protected-resource and RFC 8414/OpenID discovery only after an HTTP authentication challenge. A public server therefore remains an ordinary connection and is not shown in the OAuth status card.

The host derives a loopback redirect from the bound WebServer port and includes the local `serverName` in `/mcp/oauth/callback`. An explicit `oauth.redirectUrl` remains the override for a remote browser origin, while the other `oauth` fields supply optional client metadata, a pre-registered client, a credential reference, or scopes. Dynamic-registration information and token sets use a server-specific credential reference when `ctx.credentials` is composed; discovery metadata, PKCE state, and pending authorization state stay in the process. Restored state settles before the first network request, and token updates retain an existing refresh token when a response omits a replacement. Automatic entries join `ctx.mcpOAuth` after discovery proves that the server requires OAuth or after a durable record proves that the endpoint was already OAuth-managed. An absent or invalid record is not evidence, so the status surface does not advertise OAuth for public endpoints.

When an authorization URL is pending, the connection supervisor pauses its reconnect budget and waits for the callback. The callback completes the SDK exchange in memory and wakes one fresh connection attempt. The WebUI states that detection is automatic and presents the OAuth form only for explicit client overrides; it no longer makes an enable checkbox a prerequisite for standard discovery. The browser stores only the names of servers that already produced an authorization notice, suppressing duplicate notices across controller instances and clearing the entry when the server becomes authorized.

## Alternatives considered

- **Keep the enable checkbox and require a redirect URL** — rejected because it makes a protocol capability a user guess and fails before the server has supplied its discovery metadata.
- **Probe OAuth metadata from the browser before saving** — rejected because the Host owns MCP transport, CORS-independent discovery, credentials, and the callback route; a browser probe would duplicate the SDK flow and expose deployment details to the client.
- **Register every HTTP server in the OAuth status card** — rejected because public servers would appear to require login. Registration requires either discovery state from an authentication challenge or an existing durable OAuth record.
- **Retry while an authorization URL is pending** — rejected because repeated reconnects replace state and authorization URLs while the user is completing one flow. The supervisor now waits for the callback.

## Consequences

The WebUI path needs no OAuth-specific input for standards-compliant servers, and dynamic discovery is reused across reconnects. Loopback redirects are correct for local access; remote access must set an explicit redirect URL. Compositions without a WebServer retain static-header and explicit-OAuth behavior, but automatic browser authorization is unavailable because no callback carrier exists. OAuth client registration and tokens survive a Host restart when the MCP entry depends on a writable credential service; PKCE and pending callback state remain process-local.

## Testing

The MCP suite covers loopback callback derivation, no-WebServer fallback, one-time discovery registration, restored-record registration, absent and invalid records, discovery-state caching, and the sanitized callback/status contract. A real Loader composition test holds the credential provider in its loading phase and proves that the Web manager starts only after the provider becomes active. The MCP settings component test and browser snapshot cover the automatic-detection copy; typecheck, host/client builds, focused MCP/UI tests, and the Web plugin-config E2E keep the assembled path executable.
