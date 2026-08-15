# @deepseek-ai/dsh-client-ui-shell-bang

Web composer shell-mode surface for [`@deepseek-ai/dsh-shell-bang`](../../interaction/shell-bang/README.md).

The browser half registers two contributions:

- A renderless `conversation.input.overlay` marker that publishes `data-shell-mode` while the draft starts with `!`. The bundled stylesheet paints the composer card with the error border/tint and reduces the text-layer left padding so the leading `!` sits at the card edge.
- A `!` input-trigger source whose candidates come from the host endpoint `/api/shell-bang/complete`. The host runs fish's `complete -C` with the current session cwd, so command, subcommand, and file completions reuse the system fish installation when present. Picking a row replaces the whole leading `!…` token; Enter still submits the line, where the host plugin executes it.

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
- **Fish is optional** — without a `fish` executable on the host, the menu simply stays empty.
