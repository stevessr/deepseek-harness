# Agent Note: Web composer 中的 Provider 优先模型选择器

Status: implemented

[English](2026-08-15-web-provider-first-model-picker.md) | 中文

## 问题

Web composer 的模型目录可能包含多个 Provider、重名模型以及不同的推理控制项。即使模型列表按 Provider 分组，用户仍需扫描所有分组，而频繁调整推理强度时还要额外打开一个 Effort 子面板。

## 决策

`conversation.input.model` 选择器采用 Provider 优先的逐级选择。首屏列出可用 Provider、当前 Provider 标记和模型数量；选择 Provider 后只打开该 Provider 的模型行，并提供返回 Provider 列表的操作。Provider 目录失败仍显示在 Provider 列表中，不会隐藏成功的 Provider。选择器继续使用现有会话目录与 `session.selectModel` 调用作为唯一数据和变更路径，因此不会增加另一套 Provider 或模型约定。会话选择语义由[Web composer 中的会话模型选择](2026-07-24-web-session-model-selector.md)定义。

两个面板共用一个搜索框。Provider 面板会匹配 Provider ID、名称和模型元数据；如果命中模型，进入 Provider 后保留搜索词，使匹配模型立即可见。如果只命中 Provider，则进入下一级时清除搜索词，避免隐藏该 Provider 的模型。模型面板会匹配模型 ID、名称、说明和速度分层标签。当前未列入目录的选择不会被合成为搜索结果。

当前确切模型由适配器提供的推理级别会在 composer 的模型触发器旁显示为 ChatGPT 风格的内联拖动条。拖动会通过现有完整 `ModelSelection` 提交所选推理强度；展开 Provider／模型选择器后，列表下方仍保留带名称的推理强度选项，且只有当适配器没有模型默认值时才加入 Provider 默认项。确切模型没有推理元数据时不显示这两个控件。拖动条和展开选项始终使用适配器提供的名称和说明，不在客户端维护固定的推理级别列表。

实现使用模型选择包的 CSS Modules 和语义主题 token。`/model` 命令继续使用共享目录的 popupSelect 入口；Provider 优先的逐级选择、内联拖动条与展开后的推理选项属于 composer 的具名 seat。

## 考虑过的替代方案

**保留一个按 Provider 分组的模型列表。** 该方案选择模型只需一次点击，但不利于扫描 Provider 身份和大型目录；Provider 优先面板让路由层级明确。

**增加永久分离的 Provider 与模型控件。** 两个独立控件会重复状态并占用 composer 宽度；单个逐级选择器保持触发器紧凑，并让 Provider 步骤紧邻其模型列表。

**使用客户端定义的推理等级。** 固定标签无法表达适配器特有的 ID、默认值、说明和不支持的等级；拖动条与展开选项因此继续投影确切模型的元数据。

**增加新的 Provider 选择 wire 操作。** Provider 选择只是呈现步骤，不是需要提交的会话事实；继续提交完整的 Provider／模型／推理强度选择，可以保持 Host 在下一次组装时的原子语义。

## 影响

Provider 发现成为模型选择前的一次明确交互，模型搜索无需扫描无关 Provider。推理强度可以直接在 composer 中拖动调整，展开选择器后仍可使用带名称的精确选项；选择失败、重连、目录缺席模型和适配器默认值仍由 `ModelDirectory` 管理。选择器不会增加提示词内容，也不会改变正在执行步骤的选择。

## 测试

组件测试覆盖 Provider 优先导航、Provider／模型搜索词保留、内联拖动条、展开后的动态推理选项、推理强度提交、速度分层行、选择失败和目录缺席模型。组装后的 Web 场景通过展开选项与内联拖动条覆盖声明式推理配置及其持久化选择。
