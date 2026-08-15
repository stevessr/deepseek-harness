# @deepseek-ai/dsh-client-ui-terminal

English | [中文](README.zh.md)

Adds a loopback-only interactive shell to the Web GUI. The sidebar footer opens a root-scoped terminal panel for the selected session; command lines and control characters are written to a persistent PTY, while bounded scrollback is refreshed from the host.

## Model Experience

### Human-only surface

#### What the model sees

The panel adds no tools, prompt sections, session events, or model-visible content; the selected `session` only supplies the `Agent` owner used by the host `terminal registry`.

#### Token effect

None. The panel renders human terminal state and sends no model-facing text.

#### KV Cache effect

None. The package never assembles or sends provider requests.

## Known Limitations and Deferred Work

- The first panel is line-oriented and uses scrollback polling; it is not a full-screen terminal emulator.
- The terminal is available only when the selected Agent preset mounts `dsh-terminal` and `dsh-terminal-bash`.
- PTY output is process-local and bounded by the backend scrollback policy.
