# @deepseek-ai/dsh-shell-bang

Human `!` shell commands for chat surfaces. A prompt that is exactly `!<command>` runs through `ctx.shell` in the receiving session's workspace. The durable `command/run` / `command/done` lifecycle pair renders as an ordinary command row; a successful command consumes the prompt without a model turn, while a failed command replaces it with a model-facing diagnostic message so the model sees the output and can continue.

The same runner is registered as the `/shell` slash command. Failures from that surface also queue the diagnostic message for the model.

When the optional `webServer` service is composed, the plugin registers `GET /api/shell-bang/complete?query=<line>&cwd=<absolute path>` and answers fish completions (`fish -c 'complete -C "$argv[1]"' -- <line>`) as `{ candidates: [{ name, description? }] }`. Missing fish or an aborted request yields an empty candidate list.

## Model Experience

### Failed `!` command

#### What the model sees

The failed command's rendered stdout/stderr and exit status, wrapped in the stable system-reminder literal below.

##### Verbatim text for this field, when needed

```markdown
<system-reminder>
The shell command submitted with the `!` shortcut failed. Use the output below to diagnose the problem, fix it, and continue with the user’s request.

Command: <command>

Output:
<rendered shell result>
</system-reminder>
```

#### Token effect

Zero tokens on success; on failure, the diagnostic message plus the rendered output enters the step that the original prompt would have occupied.

#### KV Cache effect

Success appends only log-only command events and changes no model-request prefix. Failure replaces the user prompt, invalidating reuse from the replaced prompt onward; earlier request prefixes remain reusable.

## Known Limitations and Deferred Work

- **Single-message interception** — a `!` prompt sharing a step with other user input is handled independently and successful commands are removed, but the command row is always named `shell`.
- **Fish completion is web-only and click-driven** — the browser source feeds fish output into the existing trigger menu; completion for inline non-leading `!` text is intentionally unsupported.
