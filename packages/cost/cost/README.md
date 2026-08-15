# @deepseek-ai/dsh-cost

English | [中文](README.zh.md)

Model-spend accounting and price resolution for the DeepSeek Harness host. The package registers the `usageCost` projection, owns the `cost` settings namespace, loads the models.dev catalog, and exposes scoped usage summaries to host consumers such as the Web API proxy.

## Host service

The `CostService` folds `assistant/message` events that carry provider usage. The projection stores totals by provider model and per-model usage split by the host machine's local calendar day. Token counts are log-derived and do not contain prices, so changing catalog or manual prices does not rewrite historical accounting. Invalid or negative provider counts are ignored; invalid event times use the epoch day.

The `CostService.summary(query)` method accepts three scopes:

- `all` aggregates every session returned by the session query service.
- `workspace` matches sessions whose `SessionHeader.cwd` equals the requested absolute workspace path.
- `session` aggregates the exact branded session id.

Each query chooses `day`, `week`, or `month` buckets and groups rows by the provider route (`api`) or provider model id (`model`). Buckets are host-local calendar periods, weeks start on Monday, and the newest buckets are returned first. Rows and grand totals cover the complete selected corpus even when the configured `maxSeriesBuckets` limit trims the time series. The default limit is 366 and the loader accepts 1 through 3660.

Pricing resolves in this order: a manual override from the `cost` settings namespace, a models.dev catalog entry, and the configured fallback profile. Catalog data is cached permanently under the DSH home and is fetched lazily on the first pricing or summary read; refresh replaces the cached catalog. Prices are US dollars per one million tokens.

## Configuration

`pricingUrl` selects the catalog endpoint, `fetchTimeoutMs` bounds catalog requests, `defaults` supplies the fallback profile, `prices` supplies entry-level manual overrides, and `maxSeriesBuckets` bounds returned series buckets. The `cost` settings namespace layers user-authored prices over entry configuration without changing the projection.

## Model Experience

### Request context and condition

#### What the model sees

Host consumers read the accounting result through `cost.summary`; this package reads durable session events and pricing data but does not assemble or send a model request.

#### Token effect

No direct model-request token effect. It retains provider-reported usage in a session projection for accounting and calculates spend only when a summary is read.

#### KV Cache effect

None. Pricing and accounting reads do not alter model prompt prefixes or provider cache reuse.

## Known Limitations and Deferred Work

- Calendar boundaries use the host process timezone. The API does not accept a browser timezone, so a remote browser cannot request a different local-day interpretation.
- Only usage attached to `assistant/message` events is counted. Provider telemetry that is not persisted on those events is outside this package's accounting source.
- The summary returns buckets that contain usage; it does not synthesize empty periods between the oldest and newest recorded bucket.
- Projection cache entries use the current projection state version. A stale or incompatible cache is bypassed through the cold projection or direct log fold rather than migrated in place.
