# Agent Note: Web interactive shell bridge

Status: implemented

English | [中文](2026-08-15-web-interactive-shell-bridge.zh.md)

## Problem

The persistent PTY capability provides agent-owned sessions and model-facing terminal tools, but the Web GUI has no human control path for opening a shell, entering input, or inspecting live output. A browser control path must preserve the PTY ownership rule, avoid adding human text to model context, and avoid turning a host shell into a trusted-LAN capability.

## Decision

The existing persistent PTY decision remains the authority for session identity, backend lifecycle, line-oriented behavior, and deferred full-screen terminal features ([persistent PTY sessions](2026-07-16-persistent-pty-sessions.md)). The Web extension adds two package roles:

- `@deepseek-ai/dsh-terminal-web` registers a loopback-only `/terminal` generic Connection RPC channel. It exposes `open`, `write`, `read`, `signal`, `close`, and `list`. Each request resolves a live selected-session `Agent`, obtains that Agent's scoped `terminals` service through `agentPresets.serviceFor`, and delegates the exact-owner check to `TerminalSessionService`.
- `@deepseek-ai/dsh-client-ui-terminal` contributes a sidebar footer action and a root shell overlay through slots. One root store is shared by both entries. The panel writes raw UTF-8 input, submits command lines with carriage return, sends Ctrl-C as a control character, and polls bounded scrollback every 500 ms.

The standard Agent preset mounts `dsh-terminal` and `dsh-terminal-bash` in an isolated `persistent-shell` group, so selected Web sessions have an owner-scoped PTY registry. The base host layer still keeps PTY support optional. Human terminal input and output are UI state rather than session events and never become model-visible context.

The model-facing persistent Bash consumer keeps its own line-oriented protocol. Its result guidance describes arbitrary clipped command output rather than assuming a searchable file, its timeout diagnostic does not infer out-of-memory failure, and each call may provide a positive `timeoutMs` override over the plugin default.

## Alternatives considered

**Add a `terminal.*` ApiProxy domain.** Rejected for this extension because it would require synchronized changes to the central API schemas, dispatch table, client interface, fixtures, and generated maps. Generic Connection RPC already provides endpoint validation, correlation, route teardown, and authority selection for extension channels.

**Use the shared WebSocket downlink for raw PTY bytes.** Deferred because the runtime owns one stream sink and the first human panel only needs bounded scrollback. Polling keeps the existing frame union unchanged and makes the retained-output bound explicit.

**Allow trusted-LAN authorities to use the bridge.** Rejected because the bridge executes host commands and the trusted-host list is a DNS-rebinding fence, not authentication. The terminal channel is loopback-only.

**Ship xterm.js, resize, and full-screen application support.** Deferred because the current PTY contract is line-oriented, the repository has no terminal emulator dependency, and resize/alternate-screen semantics need a separate ownership and transport decision.

## Consequences

The Web GUI can open a persistent shell only for a live selected session whose Agent preset provides a PTY backend. Scrollback updates have polling latency and can disappear when the bounded backend buffer rolls over. PTY state remains process-local and is closed with the Agent scope. The browser receives no raw host-shell channel over LAN, while local users gain a direct human input path that remains separate from model logs and tool results.

The generic RPC choice leaves the normal API roster unchanged and makes the bridge removable through ordinary Cordis effect disposal. The shared UI store survives slot remounts without making the PTY itself a browser-owned singleton.

## Testing

The PTY service and local backend tests cover raw writes, serialization, active-send exclusion, write failure recovery, and closing/exited states. `terminal-web` tests cover loopback registration, the complete RPC lifecycle, malformed payloads, foreign owners, and unknown terminal ids. `ui-terminal` tests cover real slot registration and teardown, bilingual copy, controller transitions, polling, command submission, interrupt, close, and error rendering.

## Related

- [Persistent PTY sessions](2026-07-16-persistent-pty-sessions.md) — owner-scoped PTY semantics and deferred terminal behavior.
- [Web terminal card](2026-07-28-web-terminal-card.md) — model tool-result presentation, separate from this human-controlled PTY panel.
