# Agent Note: 按范围统计 token 用量和费用

Status: implemented

[English](2026-08-15-scoped-token-usage-cost-reports.md) | 中文

## Problem

cost 能力需要回答 token 用量发生在哪个范围、发生在什么时候，以及用户要查看 API 路由还是模型。只有全量模型表无法支持工作区或会话排查，也无法在不重复读取日志的情况下提供日、周、月趋势。

## Decision

`usageCost` projection 保存 API 路由、按模型的全日志合计，以及按主机本地日历日（`YYYY-MM-DD`）拆分的模型用量。状态版本为 2。价格仍在读取汇总时解析，因此目录或手动价格变化不会使 token 账本失效。

费用汇总请求使用带判别字段的范围联合类型：`all` 汇总全部会话，`workspace` 精确匹配 `SessionHeader.cwd`，`session` 按带品牌的会话 id 精确匹配。请求还选择 `day`、`week` 或 `month`，以及 `api` 或 `model` 分组。每周从周一开始。响应提供完整范围的 `rows` 和 `totals`，以及按最新优先排列的 `buckets`；限制只裁剪时间序列，不裁剪完整范围的合计。

Web API 在 wire 边界校验范围所需的目标。设置客户端通过三个选择器族提供范围、时间粒度和分组，从框架 hook 解析默认工作区或会话目标，同时展示输入 token 合计、分离的记账类别和次要费用，使用可互动的 Recharts 面积图，以柔和的单调曲线展示每个 API/模型分组，并在会话范围同时保留工作区和会话目标选择器。客户端 fixture 复刻主机本地日历分桶，使 GUI 测试使用与 host 相同的响应字段。

## Alternatives considered

**每次汇总请求都折叠所有会话日志。** 拒绝，因为已有的实时、缓存、冷读取和直接折叠 projection 阶梯负责持久用量读取；逐请求重放会放弃共享账本，使新增时间序列的成本随保留日志历史增长。

**每次请求携带浏览器时区。** 拒绝，因为主机拥有日历日 key，浏览器 GUI 预期与主机运行在同一台机器上。增加第二个时区权威会导致浏览器跨越时区后同一份报告发生变化。

**返回同时包含 API 和模型 key 的单一未分组矩阵。** 拒绝，因为 API 路由和模型 id 是两个不同的问题，混合 key 空间无法提供稳定的行语义。显式分组选择器让每个行和时间桶分组保持明确。

**把选择器状态持久化到 cost 设置 namespace。** 拒绝，因为范围和目标是查看状态，不是记账策略；持久化会话 id 或工作区路径可能使之后的设置页指向已删除对象。页面挂载时从 全部 / 天 / 模型 开始。

**继续使用手写 SVG 折线渲染时间线。** 拒绝，因为自定义渲染器没有统一的悬停、焦点和响应式图表布局交互模型；维护中的 Recharts 组件提供这些行为，同时使用单调插值让曲线保持柔和而非出现尖角。

## Consequences

状态版本 2 之前写入的 projection cache 不作为当前 snapshot 复用；服务会回退到冷 projection 或直接折叠日志。日历报告遵循主机时区，并且只暴露包含用量的时间桶。因此 GUI 不承诺显示空白时间段，也不提供远程时区选择器。

projection 为每个模型保留按日记录，汇总时按当前价格表重新计算费用。这样修改价格无需重写持久用量即可立即反映，但每个 projection snapshot 都要保留日历拆分。

## Testing

cost 包测试覆盖 projection、日历、loader 组合和汇总读取阶梯，包括全部/工作区/会话范围、API/模型分组、日/周/月时间桶、限制和空数据。API proxy 测试覆盖 payload 转发和非法范围请求。客户端 store 与组件测试覆盖 query 构造、选择器、目标默认值、会话范围的组合目标选择器、稀疏时间线图渲染和价格写入。

## Related

- [Cost 包参考](../../../../packages/cost/cost/README.md)：host service、配置、价格和记账限制。
- [Cost 设置客户端参考](../../../../packages/client/ui-settings-cost/README.md)：选择器行为、价格编辑器和浏览器限制。
