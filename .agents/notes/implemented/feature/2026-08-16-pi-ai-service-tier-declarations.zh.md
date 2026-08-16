# Agent Note: llm-pi-ai 中的提供方与模型服务等级声明

Status: implemented

[English](2026-08-16-pi-ai-service-tier-declarations.md) | 中文

## 问题

提供方速度别名与请求服务等级是两种不同的选择。提供方别名会选择另一个模型，而服务等级会改变所选模型的服务方式。pi-ai 通过按模型提供的流式 API 暴露提供方原生服务等级值，但已配置的路由没有提供方无关的声明、确切模型元数据、校验、持久化或 Web 控件来表达这项能力。

这项能力还存在两个配置层级。一个提供方可以为其模型提供一组共同能力，而某个模型可以替换这组能力或将其禁用。原生 wire 值并不跨提供方稳定，因此模型声明必须能把用户可见的 id 映射为发送给 pi-ai 的值。

## 决策

`dsh-llm` 拥有品牌化的 `ServiceTierId` 和确切模型的 `LlmModelServiceTierInfo` 元数据。一项能力包含有序的展示条目和可选默认值。`LlmCallConfig`、`GenerateOptions`、`EpochHeader` 以及 Host／client 的 `ModelSelection` 都携带可选的所选 id；`adapterDefaults.serviceTier` 标记由确切模型元数据具体化的值。通用运行时拒绝空 id 列表或重复 id，拒绝不在声明中的默认值，并拒绝已解析模型未公布的显式 id。

`llm-pi-ai` 在提供方与模型 profile 上接受服务等级声明。`true` 声明 `standard`、`fast` 和 `ultrafast`，并分别使用同名 wire 值。字符串数组把每个 id 同时作为 wire 值；record 把每个展示 id 映射到提供方 wire 值。模型声明会替换继承的提供方能力，而 `false` 会禁用它。缺少模型声明时继承提供方能力。`serviceTierDefault` 必须命名一个已声明的 id；没有显式默认值时，已声明的 `standard` 会成为默认值。

适配器保持展示 id 与 pi-ai wire 值分离。原生映射包含 `auto`、`default`、`flex`、`scale`、`priority` 和 `null` 等值；适配器在分派前依据配置声明翻译所选 Harness id。选定服务等级时，适配器通过 pi-ai 完整的 `Models.stream(...)` 路径分派，并将 wire 值作为 `options.serviceTier` 传入，使提供方收到 `service_tier` 选项。没有选定服务等级的请求继续使用现有的 `streamSimple(...)` 路径。

确切服务等级元数据通过 `session.models` 发布。`session.selectModel` 校验并持久化完整选择，Agent 默认值与现有提供方／模型和推理字段一起存储它，请求头记录生效值以便重建。Web 模型选择器在“更多设置”中公开确切模型的服务等级，并在推理强度旁保留该选择。旧的 `LlmProviderInfo.tiers` 行仍是模型别名，绝不会变成服务等级行。

## 考虑过的替代方案

**复用提供方的 `fast` 与 `ultrafast` 别名。** 被拒绝，因为这些别名会选择另一个模型，并且有意只持久化目标提供方／模型。服务等级是请求偏好，可以使用任意提供方原生 id，并且在模型选择后仍必须可见。

**定义一个核心拥有的服务等级枚举。** 被拒绝，因为 `standard`、`fast` 和 `ultrafast` 是声明简写的默认值，不是所有提供方共用的词汇。pi-ai 提供方使用 `flex` 或 `priority` 等原生值，核心必须携带不透明 id，而不能导入提供方概念。

**只在提供方层声明服务等级。** 被拒绝，因为不同确切模型支持的服务等级可能不同。模型声明会替换继承能力，`false` 则为模型提供明确移除提供方级能力的方式。

**传递任意 pi-ai options 对象，或让选定服务等级继续使用 `streamSimple()`。** 被拒绝，因为任意 options 会绕过确切模型校验和持久重建，而 `streamSimple()` 不携带完整的服务等级请求路径。适配器翻译已经校验的 id，并且只在选定服务等级时使用 `Models.stream()`。

## 后果

运维人员可以声明稳定的选择词汇和提供方 wire 映射，而无需为每个新的原生值修改通用 LLM 包。没有声明的模型没有服务等级控件；显式模型声明即使提供方声明了能力也具有权威性。无效声明在 profile 解析期间失败，无效的已选 id 则在提供方 I/O 前失败。

所选服务等级只有在请求准备阶段写入 `request/header` 后才对模型可见，因此恢复和后续 loop 步骤会重建相同的请求偏好。适配器派生的默认值带有标记，并在后续提议前移除，使路由变化能够解析自身默认值；显式用户选择没有该标记并保持持久。这样可以把默认值具体化与用户意图分开。

服务等级元数据在推理强度旁增加了第二项确切模型控件，但不会扩展提供方别名模型列表，也不会增加第二条选择路径。client 不能发明服务等级，提供方别名也不能静默变成服务等级选择。

## 测试

配置测试覆盖简写、继承、模型替换、显式禁用、无效默认值以及省略字段与 `false` 的区别。通用 LLM、session、Agent、Agent-loop、默认模型、Host 和选择器测试覆盖元数据校验、默认值具体化、请求头相等性、请求恢复、持久化、选择传播和“更多设置”。适配器测试验证通过 `Models.stream()` 的 OpenAI Responses 服务等级 wire 分派，并保留无服务等级时的 `streamSimple()` 路径。通用 LLM、pi-ai、session、Agent、Host 和 client 包参考文档记录了服务等级行为。

## 相关决策

通用能力与请求重建规则扩展了[适配器负责的推理强度能力](../architecture/2026-07-24-adapter-owned-reasoning-effort-capabilities.md)。pi-ai 声明层与[逐模型推理声明](2026-08-08-pi-ai-per-model-reasoning-declarations.md)兼容。Web 扩展更新了[Web composer 模型选择器设置](2026-08-15-web-provider-first-model-picker.md)和[会话模型选择](2026-07-24-web-session-model-selector.md)，而提供方速度别名仍由[提供方激活和速度分层别名](2026-08-14-provider-activation-and-tier-aliases.md)负责。
