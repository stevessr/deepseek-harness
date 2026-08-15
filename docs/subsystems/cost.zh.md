# Cost 记账

[English](cost.md) | 中文

cost 能力记录已提交 session message 中由提供方报告的 token 用量，从手动设置和 models.dev 解析价格，并为 host consumer 提供按范围统计的汇总。包参考见 [@deepseek-ai/dsh-cost](../../packages/cost/cost/README.md)。

Source：[`packages/cost/cost/src/index.ts`](../../packages/cost/cost/src/index.ts) 和 [`packages/cost/cost/src/types.ts`](../../packages/cost/cost/src/types.ts)

## 记账和日历语义

`usageCost` projection 是纯日志折叠结果，保存模型总量、每个模型首次观察到的 API 路由，以及按主机本地日历日拆分的模型总量。cost service 将这些日记录分组成从周一开始的周或日历月，projection 不包含价格数据。

汇总 service 按全部会话、精确工作区 cwd 或精确会话 id 过滤会话 corpus，返回所选 corpus 的 rows 和 totals，以及按最新优先排列的稀疏时间序列。API 分组使用提供方路由，模型分组使用提供方模型 id。Web API schema 要求 workspace 和 session 范围必须携带对应目标字段。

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

## 价格解析

`cost` settings namespace 中的手动价格优先于目录价格；没有目录条目的模型使用配置的默认 profile。目录 cache 永久保留，只有首次使用且没有 cache 时，或显式刷新时才更新。
