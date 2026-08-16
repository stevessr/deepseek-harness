# Agent Note: Scoped token-usage cost reports

Status: implemented

English | [中文](2026-08-15-scoped-token-usage-cost-reports.zh.md)

## Problem

The cost capability needs to answer where token usage occurred, when it occurred, and whether the user wants provider routes or provider models. A whole-corpus model table cannot support workspace/session investigation or a day/week/month trend without replaying logs or folding the same facts separately for each request.

## Decision

The `usageCost` projection stores provider route, whole-log model totals, and per-model usage totals keyed by host-local `YYYY-MM-DD` day. Its state version is 2. Pricing remains a read-time concern, so catalog and manual-price changes do not invalidate token accounting.

The cost summary request is a discriminated scope union: `all`, `workspace` by exact `SessionHeader.cwd`, or `session` by branded session id. It also selects `day`, `week`, or `month` buckets and the `api` or `model` dimension. Weeks begin on Monday. Responses carry complete-scope `rows` and `totals` plus newest-first `buckets`; series limits trim buckets without trimming whole-scope totals.

The Web API validates required scope targets at the wire boundary. The settings client exposes the three selector families, resolves default workspace/session targets from framework hooks, shows total input volume alongside its separate billing classes and secondary spend, renders the timeline with the interactive Recharts area chart using soft monotone curves for each API/model group, and keeps workspace and session target pickers visible together in session scope. The client fixture mirrors host-local calendar bucketing so GUI tests exercise the same response fields as the host.

## Alternatives considered

**Fold every session log for every summary request.** Rejected because the existing live, cached, cold, and direct projection ladder already owns durable usage reads; per-request log replay would discard that shared accounting and make the new series scale with retained history.

**Send a browser timezone with each query.** Rejected because the host is the owner of calendar-day keys and the browser GUI is intended to run beside that host. A second timezone authority would make the same report change when a browser crosses a timezone boundary.

**Return one ungrouped matrix containing both API and model keys.** Rejected because the API route and model id are different user questions and a mixed key space cannot provide stable row semantics. The explicit dimension selector keeps each row and bucket group unambiguous.

**Persist selector state in the cost settings namespace.** Rejected because scope and target are viewing state, not accounting policy; persisting a session id or workspace path would make a later settings visit point at a potentially removed object. The mounted page starts from 全部 / 天 / 模型.

**Keep the timeline as hand-built SVG polylines.** Rejected because the custom renderer had no shared interaction model for hover, focus, and responsive chart layout; the maintained Recharts components provide those behaviors while its monotone interpolation keeps the series soft rather than angular.

## Consequences

Projection caches written before state version 2 are not reused as current snapshots; the service falls through to cold projection or direct log folding. Calendar reports follow the host timezone and expose only buckets containing usage. The GUI therefore does not promise empty periods or a remote timezone selector.

The projection retains one day record per model and the summary recomputes spend for the selected price table. This makes price edits immediately visible without rewriting durable usage, at the cost of retaining calendar splits in every projection snapshot.

## Testing

The cost package covers projection, calendar, loader composition, and summary ladders, including all/workspace/session scopes, API/model grouping, day/week/month buckets, limits, and empty corpora. The API proxy tests cover payload forwarding and malformed scoped requests. The client store and component suites cover query construction, selectors, target defaults, combined session target pickers, sparse timeline chart rendering, and price writes.

## Related

- [Cost package reference](../../../../packages/cost/cost/README.md) — host service, configuration, pricing, and accounting limitations.
- [Cost settings client reference](../../../../packages/client/ui-settings-cost/README.md) — selector behavior, price editor, and browser limitations.
