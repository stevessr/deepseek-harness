# Agent Note: Model picker settings in the Web composer

Status: implemented

English | [中文](2026-08-15-web-provider-first-model-picker.zh.md)

## Problem

The Web composer model catalog can contain several providers with overlapping model names and different reasoning and service-tier controls. The frequent path should expose the current provider's models and effort levels immediately, while the complete provider, service-tier, and effort inventory should remain available without adding permanent controls to the composer.

## Decision

The `conversation.input.model` trigger displays the exact model name and effective reasoning effort. Its first open lists the current provider's model rows and renders the exact model's adapter-owned effort choices as a discrete drag slider. A `More settings` item keeps Provider and model plus Service tier and Reasoning effort rows in the primary card. Hovering either row opens a context-menu-style card outside the primary card; hovering a provider in the Provider card opens its models in a second side card. Each side card uses fixed viewport coordinates, chooses the horizontal side with room, and clamps vertically before it leaves the rendered UI. Selecting a model, service tier, or effort still submits through the existing complete `ModelSelection`. Provider catalog failures remain visible in the settings surface and do not hide successful providers. The existing session directory and `session.selectModel` call remain the only data and mutation path, so the picker does not create a second provider or model contract. The session-selection semantics are defined by [Session model selection in the Web composer](2026-07-24-web-session-model-selector.md).

One search field is shared by both surfaces. On the first surface it matches model ids, names, descriptions, and speed-tier labels for the current provider. In settings it matches provider ids, names, and model metadata; a provider match keeps that provider's complete preview visible, while a model match narrows the preview. An unlisted current selection is never synthesized into search results.

The current exact model's adapter-owned reasoning levels render as the drag slider's discrete stops inside the model dropdown. The first surface keeps the slider adjacent to the current provider's model rows; the effort side card repeats the named options and their descriptions. The provider-default option appears only when the adapter has no model default. The effort controls are absent when the exact model has no reasoning metadata. More settings also exposes the exact model's service tiers, names, descriptions, and default; that row is absent when the model has no service-tier metadata. The controls remain dynamic: they display adapter names and descriptions rather than client-owned effort or service-tier lists.

The implementation uses the model-selection package's CSS Modules and semantic theme tokens. The `/model` command continues to use the shared popupSelect directory entry; the current-provider surface and expanded settings layout belong to the composer's named seat.

## Alternatives considered

**Open every provider on the first click.** This makes discovery explicit but slows the common current-provider path; the first surface stays focused and More settings owns the full inventory.

**Add separate permanent provider and model controls.** Two independent controls duplicate state and consume composer width; one dropdown preserves a compact trigger and makes the provider/model cascade discoverable on hover.

**Use client-defined reasoning or service-tier choices.** Static labels cannot represent adapter-specific ids, defaults, descriptions, wire mappings, or unsupported values; the slider and expanded choices remain projections of exact-model metadata.

**Add a new provider or service-tier wire operation.** Provider selection and service-tier changes remain part of one complete session selection; the existing provider/model/effort/service-tier submission keeps the host's atomic next-assembly semantics.

## Consequences

The common model-selection path stays focused on the current provider, while More settings makes provider discovery and cross-provider model selection explicit without widening the primary card. Effort changes remain in the dropdown through its slider and in the effort side card; service-tier changes remain in the Service tier side card. Selection failure, reconnect, unlisted-model, and adapter-default behavior remain owned by `ModelDirectory`. The picker does not add prompt content or alter running-step selection.

## Testing

The component suite covers the visible trigger effort, current-provider slider, More settings side cards, provider/model search, dynamic effort and service-tier options, effort and service-tier submission, speed-tier rows, selection errors, and absent catalog rows. The assembled Web scenario covers declared reasoning and service-tier profiles through the slider and side cards, their viewport-bounded layout at a narrow width, and the persisted selection.
