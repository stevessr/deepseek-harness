# @deepseek-ai/dsh-client-ui-settings-cost

English | [中文](README.zh.md)

Browser settings plugin for scoped token-use and spend reporting. It registers the Cost section in `settings.section`, reads `cost.summary` and `cost.pricing` through the connection API, and writes manual model prices through the settings namespace owned by `@deepseek-ai/dsh-cost`.

## Usage report

The section presents Chinese controls for:

- `全部`, `工作区`, and `会话` scope. Workspace reports match a selected workspace directory; session reports match a selected session id. Session scope keeps workspace and session pickers visible together, and the workspace picker filters the session choices. The current session's workspace or id is the default target when available.
- `天`, `周`, and `月` calendar buckets.
- `API` and `模型` grouping. API rows use the provider route; model rows use the provider model id.

The summary table shows total input tokens (uncached input plus cache-read and cache-write tokens), the uncached input component, output, cache-read, cache-write, calls, and secondary spend. The usage timeline uses an interactive Recharts area chart with soft monotone curves for each API or model group; hovering a point shows that group's tokens and spend. A scoped query carries a fixed presentation limit: 30 day buckets or 12 week/month buckets. The host retains whole-scope rows and totals when that limit trims the timeline. The billing fields remain separate so each price class is charged once.

The session and workspace target lists come from the framework's `useSessions` and `useWorkspaces` hooks. If a requested scope has no target, the page explains the missing session or workspace instead of sending an invalid query. The selected scope, target, granularity, and dimension live for the mounted page and are not persisted as user settings.

## Price editor

The price table shows the catalog, fallback, estimated, and manual source for each resolved model. A writable loopback settings provider enables add, edit, and reset actions. Writes carry the current namespace revision; successful writes reload the usage and pricing snapshot. Read-only deployments keep the report available and hide write controls. Price fields are non-negative USD values per one million tokens.

## Model Experience

### Request context and condition

#### What the model sees

The page displays the host's `cost.summary` result and does not participate in model request assembly.

#### Token effect

None. The page displays usage already persisted by the host and sends no model-facing text.

#### KV Cache effect

None. Changing selectors or manual price settings does not alter a model prompt prefix or provider cache reuse.

## Known Limitations and Deferred Work

- The page uses the host's calendar timezone and does not offer a timezone selector.
- The timeline chart displays only periods returned by the host summary; total token volume is its primary scale and exact spend is available on each group point.
- Selection state is mounted-page state; a reload or remount returns to 全部 / 天 / 模型.
- The browser depends on the host session and workspace lists for target pickers; an unavailable list cannot be reconstructed from the cost response alone.
