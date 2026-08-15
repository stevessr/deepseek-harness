# Agent Note: Model picker settings in the Web composer

Status: implemented

English | [中文](2026-08-15-web-provider-first-model-picker.zh.md)

## Problem

The Web composer model catalog can contain several providers with overlapping model names and different reasoning controls. The frequent path should expose the current provider's models and effort levels immediately, while the complete provider and effort inventory should remain available without adding permanent controls to the composer.

## Decision

The `conversation.input.model` picker first opens the current provider's model rows and the exact model's adapter-owned effort choices. A `More settings` item opens a two-column settings surface: the Provider row shows a provider list on hover, and hovering a provider previews its models; the Reasoning effort row shows the available levels on hover. Selecting a model or effort still submits through the existing complete `ModelSelection`. Provider catalog failures remain visible in the settings surface and do not hide successful providers. The existing session directory and `session.selectModel` call remain the only data and mutation path, so the picker does not create a second provider or model contract. The session-selection semantics are defined by [Session model selection in the Web composer](2026-07-24-web-session-model-selector.md).

One search field is shared by both surfaces. On the first surface it matches model ids, names, descriptions, and speed-tier labels for the current provider. In settings it matches provider ids, names, and model metadata; a provider match keeps that provider's complete preview visible, while a model match narrows the preview. An unlisted current selection is never synthesized into search results.

The current exact model's adapter-owned reasoning levels render as named choices inside the model dropdown. The first surface keeps those choices adjacent to the current provider's model rows; the settings surface repeats them in the effort preview and exposes descriptions on hover or focus. The provider-default option appears only when the adapter has no model default. The effort controls are absent when the exact model has no reasoning metadata. The controls remain dynamic: they display adapter names and descriptions rather than a client-owned effort list.

The implementation uses the model-selection package's CSS Modules and semantic theme tokens. The `/model` command continues to use the shared popupSelect directory entry; the current-provider surface and expanded settings layout belong to the composer's named seat.

## Alternatives considered

**Open every provider on the first click.** This makes discovery explicit but slows the common current-provider path; the first surface stays focused and More settings owns the full inventory.

**Add separate permanent provider and model controls.** Two independent controls duplicate state and consume composer width; one dropdown preserves a compact trigger and makes the expanded provider preview discoverable on hover.

**Use a client-defined reasoning scale.** Static labels cannot represent adapter-specific ids, defaults, descriptions, or unsupported levels; the slider and expanded choices remain projections of exact-model metadata.

**Add a new provider-selection wire operation.** Provider selection is a presentation step, not a committed session fact; the existing complete provider/model/effort submission keeps the host's atomic next-assembly semantics.

## Consequences

The common model-selection path stays focused on the current provider, while More settings makes provider discovery and cross-provider model selection explicit. Effort changes remain in the dropdown and are available both in the first surface and the expanded effort preview. Selection failure, reconnect, unlisted-model, and adapter-default behavior remain owned by `ModelDirectory`. The picker does not add prompt content or alter running-step selection.

## Testing

The component suite covers the current-provider model surface, More settings hover previews, provider/model search, expanded dynamic effort options, effort submission, speed-tier rows, selection errors, and absent catalog rows. The assembled Web scenario covers a declared reasoning profile through the dropdown and expanded settings, plus its persisted selection.
