# Agent Note: Shell execution objects and completion

Status: implemented

English | [中文](2026-08-16-shell-execution-objects-and-completion.zh.md)

## Problem

The shell-bang completion route invokes fish directly, caps results at a small fixed count, and requests the host again for every query refinement. Command execution itself always invokes bash, so completion syntax and execution syntax cannot follow a selected shell or a custom executable.

## Decision

The `dsh-shell` service exposes optional execution objects and bounded completion without requiring every provider to implement them. `ShellExecution` carries an id, executable path, and `ShellSyntax`; `ShellExecRequest.executionId` selects an object for trusted in-process callers, and the resolved spec carries that object into local and sandbox argv construction. The model-facing bash tool does not expose this selector and keeps the configured default. `LocalBashExecutor` rejects a spec without a resolved execution object instead of silently selecting bash; callers pass the result of `resolve()` to `run()` or `start()`.

`LocalBashExecutor` provides `bash`, `dash`, `zsh`, `fish`, and `ash` objects by default. `shellPaths` is an array of `{ path, syntax }` records, so every custom executable declares its completion grammar instead of relying on basename inference. `defaultShell` selects the object used by ordinary commands, and completion uses `completionLimit` and `completionTimeoutMs` bounds. The sandbox provider confines the selected executable and command as one argv instead of reconstructing a bash command.

The local completion provider dispatches by syntax: fish uses `complete -C`, bash and zsh return command-name candidates, and dash, ash, and custom paths configured with `posix` enumerate executable names from PATH. PATH fallback scanning has directory, entry, and completion-deadline bounds. The shell-bang route delegates to `ctx.shell.complete`, accepts an optional execution id, derives cwd from the live session id, and fails closed when the session has no usable cwd.

Both shell-bang surfaces record the resolved execution object as `shellProfile` on `command/run`; the rendered result header includes the profile id, and the replayed command row displays that logged id. The browser and replay paths therefore do not infer historical shell choice from current settings.

The browser source keeps one successful answer per session/workspace/settings-revision cache key, refreshes least-recently-used entries within a fixed bound, and reuses an answer when the new query only appends non-whitespace characters. It filters and ranks token-relative rows locally and refreshes the complete insertion hint so selecting a candidate preserves the typed command prefix. The settings card exposes the default shell and each custom path's grammar through the shared page-style menu selector, so the same choice controls completion and `!` execution.

## Alternatives considered

**Keep completion fish-only.** Rejected because a shell choice would affect command execution but not the menu, and deployments without fish would have no useful completion. The provider now gives each supported grammar an explicit strategy and fails closed to an empty list when an executable is unavailable.

**Store shell selection only in browser state.** Rejected because browser-only state cannot change the host command that runs the submitted `!` line. The default is stored in the shell settings namespace and is read by both the completion and execution paths.

**Encode the selected shell into the command text.** Rejected because it would change the user-visible command, complicate quoting, and leak UI selection syntax into command history and model diagnostics. Execution-object selection remains provider configuration or a trusted request field.

**Wrap the selected command in a bash command.** Rejected because the outer bash would own parsing and sandbox argv would no longer represent the selected executable. Local and sandbox providers construct `<path> -c <command>` directly.

**Infer a historical shell from current settings during replay.** Rejected because settings can change after a command is logged. The selected execution object is durable command metadata, and the rendered result and command row use that recorded id.

## Consequences

The POSIX local provider supports the five built-in choices and custom executables that accept `-c`; custom grammar is explicit in configuration. Fish provides the richest grammar-aware completion; bash and zsh completion is command-name based, and dash, ash, and `posix` custom paths use bounded PATH discovery. Programmable adapters use the managed shell run path, so sandbox providers confine the selected executable; adapters have query, timeout, and stdout bounds, while PATH discovery does not load shell-specific completion functions. The web route additionally caps candidate items, fields, and serialized bytes, and cancels provider work when the request disconnects. Client refinements reduce host traffic while cache keys include session workspace identity and the cache remains bounded.

PowerShell rejects a supplied POSIX execution id instead of silently running PowerShell. Providers that do not override the optional execution or completion methods retain their existing invocation behavior and return no selectable roster or completion rows. The settings namespace is shared by provider families; the POSIX provider advertises the selector controls, while the PowerShell provider marks them unavailable and the card hides them.

## Testing

Focused provider tests cover the built-in roster, explicit custom grammar, default resolution, command-name and bounded PATH completion, invalid selection, completion bounds, and helper parsing. Sandbox tests assert that the programmable completion adapter reaches confinement with the exact selected-shell argv. PowerShell tests assert that POSIX execution ids fail closed. Shell-bang tests cover session-bound cwd, request cancellation, response caps, disposal, profile logging, and profile-labeled output; conversation tests cover replayed profile rendering; the keyless shipped-composition browser test covers execution, persistence, reload, and the stable UI golden. Client tests cover non-whitespace cache reuse, workspace-key invalidation, LRU eviction, whitespace invalidation, ranking, and complete insertion hints. The settings card tests cover structured custom path/grammar staging, the page-style menu selector, and existing save/reset behavior. Lint and type-equivalence checks cover the service and generated subsystem API.

## Related

- [Web interactive shell bridge](2026-08-15-web-interactive-shell-bridge.md) — human terminal input and PTY ownership remain separate from one-shot shell-bang execution.
- [PowerShell executor and tool](2026-08-01-pwsh-tool-and-executor.md) — the Windows provider remains a separate shell family and does not inherit POSIX selection.
- [Shell subsystem reference](../../../../docs/subsystems/shell.md) — current service vocabulary and generated Cordis API.
