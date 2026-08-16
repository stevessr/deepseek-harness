# @deepseek-ai/dsh-client-ui-shell-bang

English | [中文](README.zh.md)

Web composer shell-mode surface for [`@deepseek-ai/dsh-shell-bang`](../../interaction/shell-bang/README.md).

The browser half registers two contributions:

- A renderless `conversation.input.overlay` marker that publishes `data-shell-mode` while the draft starts with `!`. The bundled stylesheet paints the composer card with the error border/tint and reduces the text-layer left padding so the leading `!` sits at the card edge.
- A `!` input-trigger source whose candidates come from the host endpoint `/api/shell-bang/complete`. The browser sends the active session id; the host derives cwd from that session and uses the configured default shell execution object, so completion follows its grammar. Activation binds the `shell` settings namespace through `ctx.settingsScope`, so settings revisions invalidate cached completions. The browser keeps one successful answer per session/workspace/settings-revision key, bounds the cache, and refines it locally when the query only appends non-whitespace characters; a row carries the complete insertion hint so token-relative shell results preserve the typed command prefix. Enter still submits the line, where the host plugin executes it with the same configured default shell.

The input-trigger pipeline treats a leading `!` as a whole-line trigger, including spaces after the first token, which is what lets fish complete `git checkout ` and file arguments.

## Model Experience

### Composer shell-mode input

#### What the model sees

Nothing additional. The browser half never changes the submitted text; the host plugin owns the only model-visible behavior.

#### Token effect

Zero direct tokens; the submitted `!` line is consumed or rewritten by the host plugin.

#### KV Cache effect

None directly; the host plugin's success/failure rewrite decides whether a model request changes.

## Known Limitations and Deferred Work

- **Completion is click/Enter-menu driven, not inline ghost text** — candidates ride the standard trigger menu; no custom inline completion engine is added.
- **Completion depends on the selected provider** — fish supplies the richest native grammar completion; bash and zsh provide command-name completion, while dash, ash, and custom paths explicitly configured with the `posix` grammar enumerate executable names from PATH.
