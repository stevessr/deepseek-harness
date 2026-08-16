# Agent Note: Rounded settings menus

Status: implemented

English | [中文](2026-08-16-rounded-settings-menus.zh.md)

## Problem

Native select controls gave plugin, MCP, and Skills settings browser-dependent surfaces. The existing plugin card menu and the Skills mode selector also used different control implementations, so a theme change did not produce one consistent settings interaction.

## Decision

All plugin settings choices use the shared `Menu` primitive with a capsule trigger, theme aliases, selected-item feedback, keyboard-accessible menu semantics, and portal placement. Existing plugin choice fields use the common `ChoiceMenu`; MCP transport and Skills mode add the same controlled pattern for their page-specific state.

## Alternatives considered

**Keep native selects and only change their appearance.** Rejected because browser-owned option lists cannot reliably follow the WebUI theme or avoid clipping inside overflow containers.

**Create a separate dropdown component for every settings page.** Rejected because duplicated trigger behavior would let accessibility, selected-state, and dismissal behavior drift between plugin cards, MCP, and Skills settings.

## Consequences

Settings selectors now open the same rounded menu surface in light and dark themes, including when the field is inside a clipped card or panel. The browser-native option role is replaced by the shared menu-item role, so focused tests and future consumers must select values through the menu interaction rather than dispatching a native change event.

## Testing

Focused plugin field, plugin section, Skills section, and Skills stylesheet tests cover menu selection, transport patching, read-only state, mode hints, and theme aliases. Package TypeScript checks and bundles remain part of the final validation.

## Related

- [Plugins settings reference](../../../../packages/client/ui-settings-plugins/README.md) — plugin cards and MCP settings.
- [Skills settings reference](../../../../packages/client/ui-settings-skills/README.md) — grouped skill inventory and mode policy.
