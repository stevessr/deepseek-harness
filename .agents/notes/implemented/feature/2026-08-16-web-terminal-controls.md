# Agent Note: Web terminal controls

Status: implemented

English | [中文](2026-08-16-web-terminal-controls.zh.md)

## Problem

The Web GUI terminal plugin exposed a sidebar footer button even though the terminal surface is a page-level overlay, and the terminal settings used native select controls that did not match the rest of the settings page.

## Decision

`@deepseek-ai/dsh-client-ui-terminal` registers the root `shell.overlay` contribution only. The sidebar footer action, its trigger component, and its sidebar dependency are removed; PTY ownership, overlay rendering, and programmatic session transport remain unchanged.

The terminal settings use the shared page menu primitive for the default shell and each custom shell path's completion grammar. The trigger uses the page token colors, capsule radius, focus ring, disabled state, selected item, and portal menu behavior instead of a browser-native select.

## Alternatives considered

- Keep the sidebar footer action — this would expose a page-level overlay through a navigation-only control and would require the sidebar to own terminal UI state.
- Keep native selects — this would preserve browser defaults but leave terminal settings visually and behaviorally inconsistent with the shared settings menus.

## Consequences

The terminal overlay no longer has a page-provided open button, so hosts decide how to expose or mount the overlay. Shell settings retain keyboard-accessible menu selection and preserve the existing JSON edit/reset flow for execution objects and custom paths. Generic settings selectors remain unchanged outside the terminal controls.

## Testing

Focused `ui-terminal` and `ui-settings-plugins` tests cover overlay-only slot registration, trigger removal, menu selection, disabled state, and custom grammar edits. TypeScript checks and package bundles pass for both client packages.

## Related

- [Web interactive shell bridge](2026-08-15-web-interactive-shell-bridge.md) — PTY transport and overlay lifecycle.
- [Shell execution objects and completion](2026-08-16-shell-execution-objects-and-completion.md) — host-side shell selection and completion settings.
