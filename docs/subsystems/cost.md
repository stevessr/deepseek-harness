# Cost accounting

English | [中文](cost.zh.md)

The cost capability records provider-reported token usage from committed session messages, resolves prices from manual settings and models.dev, and serves scoped summaries for host consumers. The package reference is [@deepseek-ai/dsh-cost](../../packages/cost/cost/README.md).

Source: [`packages/cost/cost/src/index.ts`](../../packages/cost/cost/src/index.ts) and [`packages/cost/cost/src/types.ts`](../../packages/cost/cost/src/types.ts)

## Accounting and calendar semantics

The `usageCost` projection is a pure log fold. It stores model totals, the first provider route observed for each model, and per-model totals for host-local calendar days. The cost service groups those day records into Monday-starting weeks or calendar months without including price data in the projection.

The summary service filters the session corpus by all sessions, exact workspace cwd, or exact session id. It returns rows and totals for the selected corpus plus a sparse newest-first time series. API grouping uses provider routes; model grouping uses provider model ids. The Web API schema requires the target field for workspace and session scopes.

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — this section is byte-identical in both language sides of the page. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxcost--costservice"></a>

### `ctx.cost` — `CostService`

Cost capability service: registers the usageCost projection, owns the permanent models.dev catalog cache, resolves prices, and serves the pricing and whole-user spend summaries. Catalog I/O is lazy — the cache loads on first need and the initial fetch runs only when no cache file exists yet, so deployments that never open the cost surface make no network requests.

```ts cordis-catalog
/**
 * Current pricing surface: catalog state plus one resolved row per catalog
 * entry and per manual-only override, sorted by model id. Never rejects —
 * a failed catalog load serves manual rows and defaults and reports the
 * failure in sourceError.
 * @param signal - optional cancellation for the first-need catalog load.
 * @returns the pricing snapshot.
 */
async pricing(signal?: AbortSignal): Promise<PricingSnapshot>

/**
 * Fetch the models.dev catalog now and persist it as the permanent cache,
 * replacing the in-memory table. Concurrent calls share one fetch; a
 * failed fetch keeps the last good catalog and reports the failure in the
 * snapshot.
 * @param signal - optional external cancellation.
 * @returns the pricing surface after the refresh settles.
 */
async refresh(signal?: AbortSignal): Promise<PricingSnapshot>

/**
 * Scoped usage report: list every session through the session-query seam,
 * keep the ones the scope selects (all, one workspace's cwd, or one
 * session), read each one's usageCost projection (live snapshot, cached
 * checkpoint, cold fold, or a direct stored-log fold without a cache
 * service), and price each model with the active table. Rows and series
 * groups follow the dimension (provider route or model id); series buckets
 * follow the granularity over host-local calendar days, newest first, and
 * only buckets with recorded usage appear.
 * @param query - scope, granularity, dimension, and optional bucket limit.
 * @param signal - optional cancellation for the corpus listing.
 * @returns the scoped summary.
 * @throws when the session-query or session-projection seam is absent, or
 *   a workspace/session scope misses its target.
 */
async summary(query: CostUsageQuery, signal?: AbortSignal): Promise<CostSummary>
```

Source: [`packages/cost/cost/src/index.ts:180`](../../packages/cost/cost/src/index.ts)
<!-- END GENERATED cordis-surface -->

## Price resolution

A manual price in the `cost` settings namespace overrides a catalog price, and a configured fallback profile prices models without a catalog entry. The catalog cache is permanent and refreshes only on first use without a cache or an explicit refresh.
