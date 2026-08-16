# Agent Note: Provider activation

Status: implemented

English | [中文](2026-08-14-provider-activation-and-tier-aliases.zh.md)

## Problem

Operators need to keep a configured Provider available for later editing without exposing it as a live route. The route must disappear from discovery and request routing while its settings address remains usable.

## Decision

DeepSeek and pi-ai Provider settings accept `enabled`, defaulting to `true`. A disabled profile remains in the configurable-provider directory with the same settings address, but contributes no LLM adapter route. Settings replacement atomically removes or restores the route, so discovery and request routing observe the same active set.

The provider model flyout is anchored to the provider option under the pointer or keyboard focus. Its viewport placement therefore follows that provider row instead of remaining at the top of the provider list.

## Alternatives considered

**Delete disabled Providers.** Rejected because it destroys credentials, endpoint settings, and model declarations merely to stop serving requests.

**Register a disabled route and reject calls later.** Rejected because discovery would advertise an unusable Provider and errors would occur later than settings resolution.

## Consequences

Operators can suspend and restore Provider routes without re-entering their configuration. A disabled route is absent from live model discovery and cannot receive requests, while its configurable-provider entry remains available for editing.

## Testing

Provider tests cover disabled registration and atomic restoration. Configuration tests cover the surviving settings address and topology updates. The model-selection component verifies that the provider model flyout follows the hovered provider row.

## Related decisions

Request service-tier declarations and persistence are owned by [provider and model service-tier declarations](2026-08-16-pi-ai-service-tier-declarations.md). The removal of obsolete provider model-tier aliases is recorded in [removing provider model-tier aliases](2026-08-16-remove-provider-model-tier-aliases.md).