# Agent Note: Provider and model service-tier declarations in llm-pi-ai

Status: implemented

English | [中文](2026-08-16-pi-ai-service-tier-declarations.zh.md)

## Problem

Provider speed aliases and request service tiers are different choices. A provider alias selects another model, while a service tier changes how the selected model is served. pi-ai exposes provider-native service-tier values through model-specific stream APIs, but a configured route had no provider-neutral declaration, exact-model metadata, validation, persistence, or Web control for that capability.

The capability also has two configuration levels. A provider may offer a common set to its models, while one model may replace that set or disable it. Native wire values are not stable across providers, so a model declaration must be able to map a user-facing id to the value sent to pi-ai.

## Decision

`dsh-llm` owns the branded `ServiceTierId` and the exact-model `LlmModelServiceTierInfo` metadata. A capability contains ordered display entries and an optional default. `LlmCallConfig`, `GenerateOptions`, `EpochHeader`, and the host/client `ModelSelection` carry the optional selected id; `adapterDefaults.serviceTier` marks a value materialized from exact-model metadata. The generic runtime rejects empty or duplicate ids, rejects a default that is not declared, and rejects an explicit id that the resolved model does not advertise.

`llm-pi-ai` accepts service-tier declarations on provider and model profiles. `true` declares `standard`, `fast`, and `ultrafast`, each wired to itself. A string array uses each id as its wire value; a record maps each display id to its provider wire value. A model declaration replaces the inherited provider capability, while `false` disables it. An omitted model declaration inherits the provider capability. `serviceTierDefault` names a declared id, and when no explicit default exists a declared `standard` tier becomes the default.

The adapter keeps display ids separate from pi-ai wire values. Its native mappings include values such as `auto`, `default`, `flex`, `scale`, `priority`, and `null`; a selected Harness id is translated through the configured declaration before dispatch. When a service tier is selected, the adapter dispatches through pi-ai's full `Models.stream(...)` path and passes the wire value as `options.serviceTier` so the provider receives its `service_tier` option. Requests without a selected tier retain the existing `streamSimple(...)` path.

Exact service-tier metadata is published through `session.models`. `session.selectModel` validates and persists the complete selection, the Agent default stores it with the existing provider/model and reasoning fields, and request headers record the effective value for reconstruction. The Web model picker exposes the exact model's service tiers under More settings and preserves the choice beside reasoning effort. Legacy `LlmProviderInfo.tiers` rows remain model aliases and never become service-tier rows.

## Alternatives considered

**Reuse provider `fast` and `ultrafast` aliases.** Rejected because those aliases select a different model and intentionally persist only the target provider/model pair. Service tiers are request preferences, can use arbitrary provider-native ids, and must remain visible after the model choice.

**Define one core-owned service-tier enum.** Rejected because `standard`, `fast`, and `ultrafast` are the default declaration shorthand, not a universal provider vocabulary. pi-ai providers use native values such as `flex` or `priority`, and the core must carry opaque ids without importing provider concepts.

**Declare tiers only at provider level.** Rejected because exact models can support different service levels. Model declarations replace inherited capability, and `false` gives a model an explicit way to remove a provider-wide offer.

**Pass an arbitrary pi-ai options object or keep `streamSimple()` for selected tiers.** Rejected because arbitrary options bypass exact-model validation and durable reconstruction, while `streamSimple()` does not carry the full service-tier request path. The adapter translates a validated id and uses `Models.stream()` only when a tier is selected.

## Consequences

Operators can declare a stable selector vocabulary and provider wire mapping without changing the generic LLM package for every new native value. A model that has no declaration has no service-tier control; an explicit declaration is authoritative even when the provider declares a capability. Invalid declarations fail during profile resolution, and invalid selected ids fail before provider I/O.

The selected tier is model-visible only after request preparation logs it in `request/header`, so resume and later loop steps reconstruct the same request preference. Adapter-derived defaults are marked and removed before a later proposal so a route change can resolve its own default; an explicit user selection is unmarked and remains durable. This keeps default materialization separate from user intent.

Service-tier metadata adds a second exact-model control beside reasoning effort, but it does not widen the provider alias model list or add a second selection path. The client cannot invent a tier, and a provider alias cannot silently become a service-tier selection.

## Testing

Configuration tests cover shorthand, inheritance, model replacement, explicit disable, invalid defaults, and omitted-versus-false declarations. Generic LLM, session, Agent, Agent-loop, default-model, Host, and picker tests cover metadata validation, default materialization, header equality, request restoration, persistence, selection propagation, and More settings. Adapter tests verify OpenAI Responses service-tier wire dispatch through `Models.stream()` and preserve the no-tier `streamSimple()` path. The service-tier behavior is documented in the generic LLM, pi-ai, session, Agent, Host, and client package references.

## Related decisions

The generic capability and request-reconstruction rules extend [adapter-owned reasoning effort capabilities](../architecture/2026-07-24-adapter-owned-reasoning-effort-capabilities.md). The pi-ai declaration layer remains compatible with [per-model reasoning declarations](2026-08-08-pi-ai-per-model-reasoning-declarations.md). The Web extension updates [Web composer model-picker settings](2026-08-15-web-provider-first-model-picker.md) and [session model selection](2026-07-24-web-session-model-selector.md), while provider speed aliases remain governed by [provider activation and speed-tier aliases](2026-08-14-provider-activation-and-tier-aliases.md).
