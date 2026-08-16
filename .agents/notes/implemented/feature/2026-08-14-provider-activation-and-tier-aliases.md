# Agent Note: Provider activation and speed-tier aliases

Status: implemented

English | [中文](2026-08-14-provider-activation-and-tier-aliases.zh.md)

## Problem

Operators need to keep a configured Provider available for later editing without exposing it as a live route. They also need optional Fast and Ultrafast speed-alias choices in conversation model menus without creating duplicate Providers or changing the durable session selection format.

## Decision

DeepSeek and pi-ai Provider settings accept `enabled`, defaulting to `true`. A disabled profile remains in the configurable-provider directory with the same settings address, but contributes no LLM adapter route. Settings replacement atomically removes or restores the route, so discovery and request routing observe the same active set.

Provider metadata accepts `fast` and `ultrafast` aliases whose values are model IDs served by that Provider. Configuration resolution rejects unknown targets. For catalog-backed profiles, `false` explicitly removes an inherited alias while omission inherits it; this distinguishes an operator opt-out from an untouched catalog value. The Models page renders an enable checkbox for each alias and a model selector when checked.

The Web conversation directory derives client-only Fast and Ultrafast rows from valid Provider speed aliases and labels ordinary entries Standard when any alias is available. Alias rows use opaque IDs and submit the target's ordinary provider/model pair through `session.selectModel`. Speed-alias identity is not added to `ModelSelection` or `request/header`; resume, routing, and provider requests therefore continue to use the existing provider/model/effort values. This is independent from an adapter-owned request `serviceTier`, which has its own exact-model metadata and persistence contract.

The provider model flyout is anchored to the provider option under the pointer or keyboard focus. Its viewport placement therefore follows that provider row instead of remaining at the top of the provider list.

## Alternatives considered

**Delete disabled Providers.** Rejected because it destroys credentials, endpoint settings, and model declarations merely to stop serving requests.

**Register a disabled route and reject calls later.** Rejected because discovery would advertise an unusable Provider and errors would occur later than settings resolution.

**Persist a speed-alias identifier in sessions.** Rejected because speed aliases are mutable model aliases, not a provider protocol feature. Persisting the target model keeps session reconstruction independent of later alias edits; adapter-owned service tiers are a separate request preference.

## Consequences

Operators can suspend and restore Provider routes without re-entering their configuration. Tier checkboxes only appear where the Provider configuration supports aliases, and inherited aliases can be disabled explicitly. Conversation menus may show multiple rows targeting one model; after selection, the active state follows the ordinary model because no speed-alias identity survives the choice. Adapter-owned service-tier identity follows the separate exact-model request-selection path.

## Testing

Provider tests cover disabled registration, atomic restoration, alias validation, inherited alias removal, and metadata publication. Settings components cover Provider and tier checkboxes plus model-target selection. Model-selection components cover Standard, Fast, and Ultrafast rows and verify that alias clicks submit the ordinary provider/model selection.

The model-selection component also verifies that the provider model flyout follows the hovered provider row.
