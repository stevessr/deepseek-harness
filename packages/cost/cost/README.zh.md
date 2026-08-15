# @deepseek-ai/dsh-cost

[English](README.md) | 中文

DeepSeek Harness host 的模型费用记账和价格解析包。该包注册 `usageCost` projection，拥有 `cost` settings namespace，加载 models.dev 目录，并向 Web API proxy 等 host consumer 提供按范围统计的用量汇总。

## Host service

`CostService` 折叠带有提供方用量的 `assistant/message` 事件。projection 按提供方模型保存总量，并按主机本地日历日保存模型用量拆分。token 数量来自日志且不包含价格，因此目录或手动价格变化不会改写历史记账。非法或负数的提供方数量会被忽略；非法事件时间使用 epoch 日。

`CostService.summary(query)` 支持三个范围：

- `all` 汇总 session query service 返回的全部会话。
- `workspace` 精确匹配所请求绝对工作区路径对应的 `SessionHeader.cwd`。
- `session` 汇总带品牌的精确 session id。

每个请求还选择 `day`、`week` 或 `month` 时间桶，以及按提供方路由（`api`）或提供方模型 id（`model`）分组。时间桶遵循主机本地日历，周一为每周起点，结果按最新优先返回。即使 `maxSeriesBuckets` 限制裁剪时间序列，rows 和总量仍覆盖完整范围。默认限制为 366，loader 接受 1 到 3660。

价格按以下顺序解析：`cost` settings namespace 中的手动覆盖、models.dev 目录条目、配置的默认 profile。目录数据永久缓存在 DSH home 下，并在首次价格或汇总读取时惰性加载；refresh 会替换 cache。价格单位是每一百万 token 的美元。

## Configuration

`pricingUrl` 选择目录 endpoint，`fetchTimeoutMs` 限制目录请求时间，`defaults` 提供 fallback profile，`prices` 提供 entry-level 手动覆盖，`maxSeriesBuckets` 限制返回的时间桶数量。`cost` settings namespace 会在 entry 配置之上叠加用户价格，但不会改变 projection。

## Model Experience

### Request context and condition

#### What the model sees

Host consumer 通过 `cost.summary` 读取记账结果；该包读取持久 session event 和价格数据，不组装或发送模型请求。

#### Token effect

不直接影响模型请求 token。它在 session projection 中保留提供方报告的用量用于记账，并且只在读取汇总时计算费用。

#### KV Cache effect

没有。价格和记账读取不会改变模型 prompt 前缀或提供方 cache 复用。

## Known Limitations and Deferred Work

- 日历边界使用 host process 时区。API 不接收浏览器时区，因此远程浏览器无法请求不同的本地日解释。
- 只统计附加在 `assistant/message` 事件上的用量。没有持久化在这些事件中的提供方 telemetry 不属于本包的记账来源。
- 汇总返回包含用量的时间桶，不会在最早和最晚记录之间合成空白时间段。
- projection cache 使用当前 projection state version。不兼容的 cache 会通过 cold projection 或直接折叠日志绕过，不会原地迁移。
