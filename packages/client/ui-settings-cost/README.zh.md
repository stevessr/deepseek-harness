# @deepseek-ai/dsh-client-ui-settings-cost

[English](README.md) | 中文

提供按范围统计 token 用量和费用的浏览器设置插件。它在 `settings.section` 注册费用页面，通过 connection API 读取 `cost.summary` 和 `cost.pricing`，并通过 `@deepseek-ai/dsh-cost` 所有的 settings namespace 写入模型手动价格。

## Usage report

页面提供以下中文控件：

- `全部`、`工作区`、`会话` 范围。工作区报告匹配选中的工作区目录；会话报告匹配选中的会话 id。会话范围会同时显示工作区和会话选择器，工作区选择器会过滤会话选项。如果可用，当前会话的工作区或 id 会作为默认目标。
- `天`、`周`、`月` 日历时间桶。
- `API` 和 `模型` 分组。API 行使用提供方路由，模型行使用提供方模型 id。

汇总表显示输入 token 合计（未缓存输入加缓存读取和缓存写入）、未缓存输入组成、输出、缓存读取、缓存写入、调用次数和次要费用。用量时间线改为按时间顺序排列的总 token 用量面积图，并为每个 API 或模型分组绘制折线；悬停数据点可查看该分组的 token 与费用。客户端请求使用固定展示限制：天为 30 个时间桶，周/月为 12 个。host 在裁剪时间线时仍保留完整范围的 rows 和总量。记账字段仍保持分离，以便每种价格类别只计费一次。

会话和工作区目标列表来自框架的 `useSessions` 与 `useWorkspaces` hook。如果所选范围没有目标，页面会说明缺少会话或工作区，而不会发送非法请求。选中的范围、目标、时间粒度和分组只在页面挂载期间存在，不会持久化为用户设置。

## Price editor

价格表显示每个解析模型的目录、默认、估算和手动来源。可写的 loopback settings provider 会启用添加、编辑和重置操作。写入携带当前 namespace revision；成功后重新加载用量和价格 snapshot。只读部署仍显示报告，但隐藏写入控件。价格字段是每一百万 token 的非负美元值。

## Model Experience

### Request context and condition

#### What the model sees

页面展示 host 的 `cost.summary` 结果，不参与模型请求组装。

#### Token effect

没有。页面只显示 host 已持久化的用量，不发送面向模型的文本。

#### KV Cache effect

没有。改变选择器或手动价格不会改变模型 prompt 前缀或提供方 cache 复用。

## Known Limitations and Deferred Work

- 页面使用 host 的日历时区，不提供时区选择器。
- 时间线图只显示 host 汇总返回的时间段；总 token 用量是主刻度，每个分组数据点提供精确费用。
- 选择状态属于挂载页面；重新加载或 remount 后回到 全部 / 天 / 模型。
- 浏览器依赖 host 的 session 和 workspace 列表提供目标选择；cost response 本身无法重建不可用的列表。
