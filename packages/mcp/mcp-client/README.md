# @deepseek-ai/dsh-mcp-client

English | [中文](README.zh.md)

MCP client bridge plugin: connects to external [Model Context Protocol](https://modelcontextprotocol.io/) servers and registers their tools on `ctx.tools`, making them available to the model as native tools under server-qualified names (`mcp__<serverName>__<rawName>`). Static deployments can declare one server per plugin entry; the web bundle also composes a settings-backed manager for servers entered in **Settings → MCP**.

## Usage

One plugin instance per MCP server in `cordis.yml`:

```yaml
- id: mcp-github
  name: '@deepseek-ai/dsh-mcp-client'
  config:
    serverName: github
    transport: stdio
    command: npx
    args: ['-y', '@modelcontextprotocol/server-github']
    env:
      GITHUB_TOKEN: !!js process.env.GITHUB_TOKEN

- id: mcp-web
  name: '@deepseek-ai/dsh-mcp-client'
  config:
    serverName: web
    transport: streamable-http
    url: http://localhost:3000/mcp
    headers:
      Authorization: !!js '`Bearer ${process.env.MCP_TOKEN}`'
```

The model sees `mcp__github__create_issue`, `mcp__web__search`, … — the same server-qualified shape Claude Code and Codex use. HMR hot-swaps: editing the entry triggers disconnect + reconnect without process restart; an unchanged `serverName` reproduces identical tool names.

The settings-backed manager uses `ManagedMcpServerConfig` entries: the same transport fields as static composition except `oauth`. Saving the WebUI list reconciles added, edited, and removed connections without restarting the Host. The manager registers the `mcp` settings namespace only when the settings service is composed; an empty list keeps the manager loaded without opening a connection.

## Config

| Field | Transport | Required | Description |
|---|---|---|---|
| `transport` | both | yes | `"stdio"` or `"streamable-http"` |
| `serverName` | both | yes | Namespace for this server's model-facing tool names; `[A-Za-z0-9_-]{1,32}`, unique across live instances |
| `command` | stdio | yes | Executable to spawn |
| `args` | stdio | no | Arguments passed to the command |
| `env` | stdio | no | Extra env vars merged on top of scrubbed ambient env |
| `cwd` | stdio | no | Working directory for the child process |
| `url` | http | yes | MCP server URL |
| `headers` | http | no | Extra headers (e.g. auth tokens) |
| `oauth` | static http only | no | Optional static client metadata; OAuth is auto-detected from an HTTP authentication challenge when the WebServer is present and settings-backed entries reject this field |
| `toolCallTimeoutMs` | both | no | Timeout per `callTool` invocation (default 60000) |
| `failOnStartupError` | both | no | Reject plugin activation when initial connection or tool synchronization fails (default `false`) |
| `reconnect.enabled` | both | no | Reconnect automatically after a lost connection (default `true`) |
| `reconnect.initialDelayMs` | both | no | First reconnect delay in ms; doubles per consecutive failed attempt (default 500) |
| `reconnect.maxDelayMs` | both | no | Backoff ceiling in ms; also the uptime after which the attempt budget resets (default 30000) |
| `reconnect.maxAttempts` | both | no | Consecutive failed attempts per outage before giving up for good (default 10) |

For settings-backed composition, use `config: { servers: [] }`. The WebUI writes the complete `servers` array; each entry uses the transport fields above except `oauth`, plus reconnect options. Static one-server entries and the manager form are mutually exclusive per plugin row.

## Tool naming

Every MCP tool has two names: the raw MCP name (sent on the wire in `tools/call`) and the public name `mcp__<serverName>__<rawName>` registered on `ctx.tools`. Public names are normalized to the DeepSeek function-name contract (64 chars, `[A-Za-z0-9_-]`); when replacement or truncation changes the name, a deterministic 12-hex-char hash of `(serverName, rawName)` is appended so distinct tools never collapse into one name. Names are pure functions of `(serverName, rawName)` — connection order, re-syncs, and other servers never rename a tool.

- Two servers publishing the same raw name (e.g. `search`) coexist under their namespaces.
- A duplicate `serverName` across live instances fails the later plugin instance at load.
- A server listing the same tool name twice is rejected as an invalid tool list.
- A foreign registration squatting on this server's namespace rolls back the whole generation (never a partial set), with a loud error.

## Behavior

- On connect: plugin activation awaits `listTools()` and registers each tool via `ctx.tools.register()` under its public name before the composition starts its first turn. OAuth-capable HTTP connections instead register their supervisor immediately and continue discovery or user authorization in the background, so pending OAuth never blocks Host or Web UI activation. Initial connection, discovery, or registration failure is always logged; non-OAuth activation rejects when `failOnStartupError` is true and otherwise activates with no tools.
- Listens for `notifications/tools/list_changed` → re-syncs; a fetch-phase failure keeps the previous generation registered, while a registration conflict rolls back the attempted generation and leaves no tools from that server.
- Tool execute: `client.callTool({ name: rawName, arguments }, { signal })` with timeout + abort support—the public name is never sent to the server.
- Canonical success is `{ content: JsonValue[], structuredContent? }`; complete JSON MCP blocks survive for programmatic callers. A supported advertised `outputSchema` validates `structuredContent`; unsupported schema vocabulary falls back to unconstrained `JsonValue`.
- Native/model rendering keeps the existing text projection: text blocks join with newlines while image, audio, resource, and unsupported blocks become placeholders.
- On disconnect/crash: the supervisor restarts the original server config with exponential backoff (`reconnect.initialDelayMs` doubling up to `reconnect.maxDelayMs`) and re-runs discovery on success — the recovered generation replaces the previous one, so tools neither duplicate nor leak. During the outage the last good generation stays registered; calls against it fail until recovery.
- Reconnection is budgeted per outage: after `reconnect.maxAttempts` consecutive failures the server's tools are unregistered and reconnection stops until an HMR reload or Host restart. An OAuth-managed HTTP server also exposes a WebUI manual reconnect control, which resets the budget and starts a new generation without changing its settings. A connection that survives past `maxDelayMs` resets the budget, so an occasionally-crashing server recovers indefinitely while a crash-looping one — even with briefly successful connects — still exhausts the cap instead of restarting forever.
- Reconnect states are user-visible in logs: reconnecting (warn, with attempt count and delay), recovered (info), final failure and disabled-loss (error). Disposal cancels any pending reconnect. With `reconnect.enabled: false`, a lost connection keeps tools registered but failing until a reload — the manual-recovery behavior.

## Services consumed

| Service | Usage |
|---|---|
| `ctx.tools` | Register/unregister MCP tools |
| `ctx.settings` | Optionally load and watch the settings-backed server list |
| `ctx.webServer` | Optionally host automatic OAuth redirects and callbacks |
| `ctx.credentials` | Optionally resolve client secrets and persist OAuth registration and tokens; the Web bundle requires this service before starting the MCP manager |

## OAuth 2.0 for Streamable HTTP

Every Streamable HTTP connection probes OAuth automatically when the WebServer is available. Without saved state, the MCP SDK sends the first request without a token and starts RFC 9728/RFC 8414 discovery only after the server returns an authentication challenge, so public servers do not need an OAuth checkbox. With saved state, registration and tokens load before the first network request, and a restored automatic OAuth server immediately appears as authorized in the management surface. The generated loopback redirect is `http://127.0.0.1:<bound-port>/mcp/oauth/callback?serverName=<name>`. Static composition may set `oauth` to supply a redirect URL, client name, pre-registered client ID, credential reference for a client secret, and scopes; the settings-backed manager rejects that field and the custom MCP page has no OAuth override controls. A secret reference requires a client ID and resolves through `ctx.credentials`; dynamic client registration and token sets are committed under a server-specific credential reference, while discovery state and PKCE remain process-local. The shipped Web profile waits for the credential provider and persists these records in `$DSH_HOME/.credentials.yaml` by default. Custom compositions that require durable login must compose a writable credential provider and declare `credentials` in the MCP entry's `inject` list; without that service, OAuth state remains process-local and a Host restart requires authorization again. An access-token update retains an existing refresh token when the authorization server omits a replacement. Static `headers` remain supported and are sent alongside OAuth requests. OAuth-capable HTTP activation is deferred regardless of `failOnStartupError`, allowing the Host and Web UI to load while discovery or authorization is pending.

The effect-scoped callback is `/mcp/oauth/callback`. It requires the authorization code and matching OAuth state, accepts an optional server name, completes exactly one pending flow when the name is omitted, then wakes the connection supervisor to reconnect. The Host completes this callback internally; the browser never submits an authorization code. Once discovery identifies an OAuth server, its Plugin configuration card can open or copy the pending authorization URL, request a manual reconnect, and enable or disable tools from the latest successful synchronization. Tool selection is process-local and resets when the connection is disposed or the Host restarts. Callback responses are fixed text with `no-store` caching and never echo codes, tokens, verifiers, or client secrets. The optional Host bridge and card disappear cleanly when no OAuth-enabled HTTP client is active.

When the WebUI is reached through a tunnel hostname rather than loopback, the redirect URL must follow that hostname or the authorization server redirects the user's browser to `127.0.0.1`, which cannot reach the Host process. The card sends the browser page origin as `publicOrigin` on every login and manual reconnect; the Host re-derives the redirect URL to `<publicOrigin>/mcp/oauth/callback?serverName=<name>` for the next attempt. The authorization server must still list that URL among its allowed callback URIs.

## Model Experience

### Discovered MCP tools

#### What the model sees

After initial discovery succeeds, each enabled MCP tool appears as a native tool named `mcp__<serverName>__<rawName>` (or its deterministic normalized form), with the server-provided description and input schema. A successful re-sync — including the one after an automatic reconnect — replaces the generation; plugin disposal or an exhausted reconnect budget removes it. An OAuth card can disable one synchronized tool without changing server configuration; reenabling it re-syncs the current generation.

#### Token effect

Data-dependent schema cost is paid on every request while the tools are registered. Re-sync replaces rather than accumulates schemas, and the server-qualified name adds tokens to every tool definition and call.

#### KV Cache effect

Prefix-stable while the discovered tool set and schemas are unchanged. A re-sync that adds, removes, renames, or changes a tool replaces definitions and may invalidate reuse from the first changed schema token; a reconnect that recovers an unchanged list reproduces identical definitions and stays prefix-stable.

### Tool-call history and results

#### What the model sees

The public tool name and JSON arguments remain in assistant history. Text result blocks are joined with newlines into one retained Native text result; image, audio, resource, and unsupported blocks become short placeholders there. Their full JSON blocks and optional structured content remain in the execution-local canonical value, and MCP `isError` rejects the call through the registry's error path.

#### Token effect

Arguments and mapped text are retained until compaction. Binary and resource payloads are discarded rather than added to context.

#### KV Cache effect

Append-only; newly visible content follows the reusable request prefix and does not invalidate existing KV-cache entries.

## Known Limitations and Deferred Work

- **Tools are the only bridged MCP capability** — Resources and Prompts have no harness consumer and are deferred.
- **Startup timeout is inherited from the MCP SDK** — DSH does not yet expose a connection/discovery timeout. Each initialize or paginated `tools/list` request uses the SDK's 60-second default, so an unresponsive non-OAuth server or cursor chain can delay activation and any server can delay teardown while initial synchronization settles; OAuth-capable HTTP servers defer activation instead.
- **Reconnect triggers on transport close** — a crashed stdio child fires it; Streamable HTTP failures surface per request and through the SDK transport's own SSE-stream recovery, so an unreachable HTTP server is retried per call rather than respawned by the supervisor.
- **Native non-text rendering is lossy** — image, audio, and resource payloads become placeholders in model context even though the execution-local canonical value preserves their JSON blocks. Richer Native multimedia projection is deferred.
- **Unsupported MCP output schemas are not enforced** — `structuredContent` falls back to `JsonValue` when the advertised schema uses vocabulary outside the harness subset.
