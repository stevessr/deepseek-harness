# Agent Note: Provider-first model picker in the Web composer

Status: implemented

English | [中文](2026-08-15-web-provider-first-model-picker.zh.md)

## Problem

The Web composer model catalog can contain several providers with overlapping model names and different reasoning controls. A provider-grouped model list still requires scanning every group, and a second effort pane adds a step to a frequent adjustment.

## Decision

The `conversation.input.model` picker uses a provider-first drill-down. Its first pane lists usable providers with the current provider marker and model count; selecting one opens only that provider's model rows, with a back action returning to the provider pane. Provider catalog failures remain visible in the provider pane and do not hide successful providers. The existing session directory and `session.selectModel` call remain the only data and mutation path, so the picker does not create a second provider or model contract. The session-selection semantics are defined by [Session model selection in the Web composer](2026-07-24-web-session-model-selector.md).

One search field is shared by both panes. In the provider pane it matches provider ids, names, and model metadata; a model match keeps the query when the provider opens so the matching model is immediately visible. A provider-only match is cleared on drill-down so it cannot hide that provider's models. In the model pane it matches model ids, names, descriptions, and speed-tier labels. An unlisted current selection is never synthesized into search results.

The current exact model's adapter-owned reasoning levels render as a compact ChatGPT-style slider directly in the composer beside the model trigger. Dragging commits the selected level through the existing complete `ModelSelection`; the expanded provider/model picker retains the named effort choices below its list, including the provider-default option only when the adapter has no model default. Both effort controls are absent when the exact model has no reasoning metadata. The controls remain dynamic: they display adapter names and descriptions rather than a client-owned effort list.

The implementation uses the model-selection package's CSS Modules and semantic theme tokens. The `/model` command continues to use the shared popupSelect directory entry; the provider-first drill-down, inline slider, and expanded effort choices belong to the composer's named seat.

## Alternatives considered

**Keep one provider-grouped model list.** This keeps one click for a model but makes provider identity and large catalogs harder to scan; the provider-first pane makes the route hierarchy explicit.

**Add separate permanent provider and model controls.** Two independent controls duplicate state and consume composer width; one drilled picker preserves a compact trigger and keeps the provider step adjacent to its model list.

**Use a client-defined reasoning scale.** Static labels cannot represent adapter-specific ids, defaults, descriptions, or unsupported levels; the slider and expanded choices remain projections of exact-model metadata.

**Add a new provider-selection wire operation.** Provider selection is a presentation step, not a committed session fact; the existing complete provider/model/effort submission keeps the host's atomic next-assembly semantics.

## Consequences

Provider discovery is one explicit interaction before model selection, and model search does not require scanning unrelated providers. Effort changes are available directly in the composer, while the expanded picker preserves named choices for precise selection. Selection failure, reconnect, unlisted-model, and adapter-default behavior remain owned by `ModelDirectory`. The picker does not add prompt content or alter running-step selection.

## Testing

The component suite covers provider-first navigation, provider/model search retention, the direct slider, expanded dynamic effort options, effort submission, speed-tier rows, selection errors, and absent catalog rows. The assembled Web scenario covers a declared reasoning profile through both the expanded choices and direct slider, plus its persisted selection.
