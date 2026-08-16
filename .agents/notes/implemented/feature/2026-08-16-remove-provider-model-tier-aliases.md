# Agent Note: Provider model-tier aliases are not part of the model contract

Status: implemented

English | [中文](2026-08-16-remove-provider-model-tier-aliases.zh.md)

## Problem

A provider-level `fast` or `ultrafast` field substitutes one served model for another and presents duplicate choices in model configuration and conversation selectors. It does not describe a provider protocol capability, and it cannot express how one exact model should be served at different request levels.

## Decision

The provider profile contracts do not contain model-tier alias fields. `LlmProviderInfo`, the Host model catalog, and the browser model directory publish served models without synthetic provider alias rows. The model settings editor exposes model declarations and provider configuration without alias checkboxes or target selectors.

Exact-model request service tiers remain the capability for provider-native serving choices. They are declared through `serviceTiers`, published with the exact model metadata, selected in More settings, persisted as `serviceTier`, and dispatched through the owning adapter.

Provider activation remains independent: `enabled` controls whether a configured route is live while its settings address remains editable.

## Alternatives considered

**Keep provider aliases as convenience rows.** Rejected because each row points at an ordinary model already present in the catalog, duplicates model identity in every consumer, and makes a model substitution look like a protocol tier.

**Use model aliases to represent service tiers.** Rejected because service tiers are request preferences attached to one exact model and may map arbitrary provider-native wire values.

## Consequences

Model selectors show one row per served model and persist one authoritative provider/model selection. Providers that offer request-level choices declare service tiers on the exact model instead of maintaining parallel model aliases. Existing configuration containing the removed fields is rejected by the profile schemas rather than silently changing its meaning.

## Testing

LLM, adapter, Host, model-selection, and model-settings tests cover catalogs and editors without provider alias metadata or controls. The assembled Web snapshots cover the model settings surfaces, while service-tier tests cover the separate More settings path.

## Related decisions

Provider activation is owned by [provider activation](2026-08-14-provider-activation-and-tier-aliases.md). Exact-model request capabilities and wire mapping are owned by [provider and model service-tier declarations](2026-08-16-pi-ai-service-tier-declarations.md).