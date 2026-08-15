# @deepseek-ai/dsh-terminal-web

English | [中文](README.zh.md)

The loopback-only browser bridge for interactive PTY sessions. It exposes a small JSON RPC channel over `ctx.connection` and keeps ownership in `@deepseek-ai/dsh-terminal`: every request names a live Agent session, and the terminal registry performs the exact-owner check before opening, reading, writing, signalling, or closing a PTY.

The browser surface feeds retained raw PTY chunks into a Ghostty Web terminal, forwards keyboard data and viewport changes, and keeps the sanitized scrollback path available to other consumers. It does not expose the host shell to trusted LAN authorities or persist PTY data.

## Model Experience

### Human-only bridge

#### What the model sees

The bridge adds no tools, prompts, or model-visible context; interactive shell input is a human UI action and is not written to the `Agent` session log.

#### Token effect

None. The bridge transports human terminal state and sends no model-facing text.

#### KV Cache effect

None. The package never assembles or sends provider requests.

## Known Limitations and Deferred Work

- The bridge is loopback-only and requires the selected session to have a PTY backend in its agent preset.
- Raw output uses bounded cursor polling instead of a bidirectional byte stream; a cursor gap tells the browser emulator to reset its view and replay only retained output.
- Viewport resize is delegated to the selected PTY provider and may fail when that provider has no resize primitive.
- PTY state is process-local and is lost when the host exits.
