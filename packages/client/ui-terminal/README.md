# @deepseek-ai/dsh-client-ui-terminal

English | [中文](README.zh.md)

Adds a loopback-only interactive shell panel to the Web GUI. The package contributes the root-scoped Ghostty Web terminal overlay only; it does not add a sidebar terminal button. Raw output is parsed in the browser, keyboard data is written immediately, and the host retains bounded cursor-addressable output for recovery.

## Model Experience

### Human-only surface

#### What the model sees

The panel adds no tools, prompt sections, session events, or model-visible content; the selected `session` only supplies the `Agent` owner used by the host `terminal registry`.

#### Token effect

None. The panel renders human terminal state and sends no model-facing text.

#### KV Cache effect

None. The package never assembles or sends provider requests.

## Known Limitations and Deferred Work

- Browser updates use cursor-based loopback polling rather than a duplex WebSocket; a short disconnect can report a retained-output gap and reset the emulator view.
- The terminal is available only when the selected Agent preset mounts `dsh-terminal` and `dsh-terminal-bash`; a provider that cannot resize PTYs cannot honor browser viewport changes.
- PTY output is process-local and bounded by the backend scrollback policy.
