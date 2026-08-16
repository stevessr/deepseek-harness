# @deepseek-ai/dsh-client-ui-model-selection

English | [中文](README.zh.md)

Model selection plugin, browser half: TWO entries over ONE per-session directory owned by `ModelDirectoryResolver` (`ctx.modelDirectories`). For ordinary sessions, the `/model` popupSelect contribution (registered through `ctx.commandUi`) and the composer's named `conversation.input.model` seat both load the session's advisory directory through `session.models` and submit through `session.selectModel` via the same `ModelDirectory` instance. The composer trigger shows the current model and effective reasoning effort. The first model-picker surface lists models from the current provider and renders the exact model's adapter-owned effort choices as a discrete drag slider. `More settings` keeps Provider and model plus Service tier and Reasoning effort rows in the primary card; hovering either opens a context-menu-style card outside it, and hovering a provider opens its model card alongside. Each side card measures against the document viewport, chooses the horizontal side with room, and clamps vertically before it leaves the rendered UI. One search field filters the current provider's models on the first surface and provider/model metadata in settings. The selected exact model supplies its adapter-owned effort and service-tier names, descriptions, and defaults. `/model` applies the selected model's defaults, and the composer can then choose any advertised effort or service tier.

The Host-reported provider/model/reasoning/service-tier `ModelSelection` is the single selection fact, but it is echoed only when the exact provider/model pair remains in the advertised groups; an absent catalog row leaves the routable selection intact while the trigger prompts `Select model`, no stale row is synthesized, and no model or effort rows are shown until the user picks an advertised model. Directory loads and selections share a generation counter so an older response never overwrites a newer one; a connection reset drops every resident projection and repulls the Host-restored selection before display. Provider-local metadata failures list inline while usable groups stay selectable, and selection failures retain the prior selection and directory.

When the Host reports that no adapter serves the session's route (`session.models.routable`), this plugin raises a composer block through `ctx.conversation.blocks` and the input goes inert with this plugin's own copy; recovering clears it without a reload. It follows `routable` and nothing else: a `null` — before the first load, or after one failed — never blocks, or a slow Host would lock a working composer, and catalog membership never blocks either, because a route serving a model it stopped advertising is missing from the groups yet perfectly usable. The trigger's own `Select model` fallback still covers that case, which is display, not a gate.

Directories are per-session, resolved lazily through `ctx.modelDirectories.directoryFor(sessionId)`, and disposed with the session scope. Addressed subagent sessions expose neither entry, and their directory rejects loads, selections, and reconnect refreshes, because ordinary Agent-bound model RPCs would activate persisted child history outside the direct-parent continuation path.

Every resident directory refetches directly on forwarded `llm/adapters-updated` and `settings/document-updated` owner events. Provider topology, provider catalogs, and the default selection therefore converge without the Host or client runtime deriving a separate model-change alias.

The `/client` exports are the plugin body (`apply`/`inject`), `ModelDirectoryResolver`, `ModelDirectory` with its state fields, and the seat's injected face type.

## Provider tiers

Provider metadata may expose `fast` and `ultrafast` aliases alongside ordinary model rows. The directory assigns opaque presentation IDs to those rows and resolves them through the current provider/model groups; it never parses a row ID or persists a tier selection. Selecting a tier therefore uses the same `session.selectModel` wire contract as selecting its target model, and a removed or invalid alias disappears on the next directory refresh.

## Service tiers

Exact-model service-tier metadata is independent from the provider's `fast` and `ultrafast` model aliases. When a model declares tiers, **More settings** shows a Service tier row and submits the selected opaque id through `session.selectModel`; the row is absent when the exact model has no declaration. The selected tier is a request preference, so it remains attached to the provider/model selection across subsequent requests.

## Model Experience

Indirectly, through the `session.selectModel` RPC available to ordinary sessions, both entries submit the complete `ModelSelection` that the Host snapshots at the next prompt-assembly boundary, so the following request uses the selected provider, model, effort, and service tier while a running step keeps its assembled selection; the selection becomes durable only when the existing request header records a request that consumes it, and menu interaction adds no prompt content.

#### KV Cache effect

Switching the route can reduce or invalidate provider-side cache reuse for subsequent requests; the prompt prefix itself is untouched.

## Known Limitations and Deferred Work

- **No create-time or addressed-subagent selection** — both entries require an existing ordinary session's Agent; there is no draft-phase model choice to fold into session creation, and subagent continuation deliberately exposes no independent model-selection contract.
- **Directory names are presentation-only** — selection and persistence use provider/model/effort/service-tier ids; a provider whose catalog or exact-model metadata lookup fails lists as an unselectable failure row until reload.
- **No arbitrary effort or service-tier input** — the composer controls offer only the exact model's adapter-advertised values; an adapter without the corresponding metadata leaves that control absent.
