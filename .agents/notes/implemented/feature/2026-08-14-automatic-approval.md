# Agent Note: Explicit automatic approval policy

Status: implemented

English | [中文](2026-08-14-automatic-approval.zh.md)

## Problem

The approval seam had only interactive `ask` and deterministic `never` policies. Permission presets could therefore request a prompt or reject an escalation, but could not explicitly grant a requested action without an answerer. The browser permission selector exposed no automatic-approval option.

## Decision

`ApprovalPolicy` now has an explicit `always` value. `ApprovalService` resolves `always` to the existing one-shot `allowed-once` outcome before waterfall dispatch, while still recording the normal `approval/asked` and `approval/decided` audit pair. The runtime-context contribution states the automatic grant so the model-visible policy remains truthful; the policy does not create a remembered grant or bypass the requested-action scope.

The default permission preset table adds `workspace-write-auto` (`workspace-write` + `always`) beside the existing interactive and full-access presets. The existing permission settings row reads the dynamic preset enum, so the new choice is available through the WebUI without a parallel write path or client-owned settings state.

## Alternatives considered

**Treat the absence of an answerer as approval.** Rejected because a missing interaction provider must remain fail-closed rather than silently changing the meaning of the default `ask` policy.

**Add an automatic flag only to the browser.** Rejected because approval policy belongs to the host capability and must apply consistently to WebUI, headless, ACP, and SDK compositions.

## Consequences

- `ask` remains the default and still fails closed when no answerer is composed.
- `never` remains deterministic rejection and cannot be bypassed by listeners.
- `always` is an explicit deployment/session choice; it grants only the current approval request once.
- Existing sessions retain their logged policy. New sessions can select the auto preset through the existing revision-checked settings wire.
- No per-tool allowlist, remembered rule, or revocation store is introduced.

## Verification

- `pnpm exec vitest run packages/interaction/user-approval/tests/approval.spec.ts --config vitest.config.ts`
- `pnpm exec vitest run packages/interaction/permission-presets/tests/permission-presets.spec.ts --config vitest.config.ts`
- `pnpm exec tsc -b packages/interaction/user-approval/tsconfig.json packages/interaction/permission-presets/tsconfig.json --pretty false`
