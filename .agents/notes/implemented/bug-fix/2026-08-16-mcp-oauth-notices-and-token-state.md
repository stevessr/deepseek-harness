# Agent Note: MCP OAuth notices and persisted token state

Status: implemented

English | [中文](2026-08-16-mcp-oauth-notices-and-token-state.zh.md)

## Problem

The WebUI polls MCP status outside the settings page. Recreating its controller resets an in-memory notice set, so one unauthenticated server can produce the same authorization notification on every controller mount. Credential-backed OAuth state also loads asynchronously; exposing a pending URL before that load settles makes a valid saved session look unauthenticated. A token refresh response may omit a replacement refresh token, and replacing the persisted set verbatim would lose the credential needed by the next refresh.

## Decision

`McpOAuthCardController` stores only server names that have produced an authorization notice in browser local storage under a versioned key. The storage adapter is best effort and the controller keeps an in-memory set when browser storage is unavailable. A successful status read removes names for authorized, non-OAuth, URL-less, or removed servers, so a later authorization cycle can notify again. This complements the host-wide banner and leaves OAuth secrets in the Host.

`McpOAuthProvider` keeps authorization URLs hidden until its credential-backed state load settles. Its credential store holds dynamic client registration and token sets under a server-specific reference; `saveTokens` merges an incoming set with the current set and retains an existing refresh token when the incoming response omits one. The connection supervisor waits for restoration before creating the first MCP client and treats an existing valid record, including an empty post-logout record, as evidence that an automatically detected endpoint is OAuth-managed. Absent and invalid records do not create an OAuth status entry. PKCE, pending callback state, and discovery metadata remain process-local. The automatic-detection flow and callback ownership remain as documented in [the MCP OAuth detection note](../feature/2026-08-15-mcp-oauth-auto-detection.md).

## Alternatives considered

- **Keep notice deduplication in memory only** — rejected because controller lifetime is shorter than the browser session and does not represent whether the user has already seen the notice.
- **Remove the transient notice and rely only on the banner** — rejected because the banner is persistent but does not provide the notification-center signal used to reach users on any page.
- **Persist OAuth tokens in browser storage or the session log** — rejected because tokens and dynamic client secrets belong to the Host credential service, not a browser-readable or model-visible store.
- **Replace the stored token set exactly as returned** — rejected because OAuth refresh responses can omit `refresh_token` while the existing token remains valid for future refreshes.

## Consequences

One pending MCP server produces at most one authorization notification per browser storage lifetime, and the notice becomes eligible again after authorization or removal. Storage failures do not block status polling or authorization. The shipped Web profile makes the settings-backed MCP manager depend on the credential provider, so the provider's default `$DSH_HOME/.credentials.yaml` load finishes before connections capture durable OAuth storage. Custom compositions receive the same restart persistence when their MCP entry depends on a writable credential service; compositions without that service retain the process-local fallback.

## Testing

The client controller suite covers notice persistence across controller instances and clearing after authorization. The MCP suite covers hidden status during restore, credential-backed restart, restored and absent automatic-OAuth records, refresh-token retention across an access-token update, logout clearing, invalid-state sanitization, and secret-free API status. A real Loader composition test proves that the MCP manager remains pending until the credential provider becomes active, and the Web bundle test parses the shipped patch to pin that dependency.
