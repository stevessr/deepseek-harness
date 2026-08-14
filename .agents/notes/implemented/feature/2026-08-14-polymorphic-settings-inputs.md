# Agent Note: Polymorphic settings inputs and the custom MCP page

Status: implemented

English | [中文](2026-08-14-polymorphic-settings-inputs.zh.md)

## Problem

Plugin settings used one text control for values with different semantics. Retry policies exposed arrays and bounded numbers as unstructured text, and users had no WebUI page for adding MCP servers even though the host already had transport and OAuth support.

## Decision

The plugin settings client owns a small set of presentation controls with one visual language: native bounded number inputs, choice selects, checkbox multi-selects, and editable array chips. Controls remain staged-value presenters; controllers keep the wire representation and validation, so a retry code list can remain comma-separated while the UI exposes individual values. All controls use the existing DSW alias tokens, field spacing, focus treatment, and disabled states.

The Web bundle composes one settings-backed `@deepseek-ai/dsh-mcp-client` manager with `config: { servers: [] }`. The Host registers the `mcp` namespace, validates transport-specific entries and unique `serverName` values, reserves live names, and reconciles connections on committed settings changes. The API proxy explicitly exposes `mcp`; the browser package registers a top-level MCP navigation entry with staged save/discard, stdio and Streamable HTTP editors, OAuth fields, key/value maps, arrays, timeout and reconnect ranges. OAuth client secrets remain credential references and never enter the browser response.

## Consequences

The UI communicates range and collection semantics before a save, while Host schemas and cross-field validators remain authoritative at the durable boundary. The generic field controls can be reused by future cards without changing their settings controller protocol. A settings edit restarts only the affected MCP connection, and duplicate names fail closed instead of silently sharing a tool namespace. Deployments that do not compose the manager still receive an unavailable MCP page rather than an invented local configuration.

## Alternatives considered

- **Keep text inputs and document the syntax** — rejected because users cannot see valid ranges, selected values, or removable array members, and each card would keep inventing parsing affordances.
- **Put MCP configuration only in `cordis.yml`** — rejected because Web users cannot add or rotate servers without a Host restart or file access; static one-server entries remain supported for trusted composition.
- **Let the browser open MCP transports directly** — rejected because subprocesses, credentials, OAuth tokens, and tool registration belong to the Host; the browser writes settings and the manager owns connections.

\n