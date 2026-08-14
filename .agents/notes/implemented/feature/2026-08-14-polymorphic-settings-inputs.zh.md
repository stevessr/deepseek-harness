# Agent Note: 多态设置输入框与自定义 MCP 页面

Status: implemented

[English](2026-08-14-polymorphic-settings-inputs.md) | 中文

## Problem

插件设置以前用同一种文本控件承载不同语义。重试策略把数组和有范围数字显示成无结构文本；虽然 Host 已经支持传输与 OAuth，用户仍没有可以添加 MCP 服务的 WebUI 页面。

## Decision

插件设置客户端拥有一组使用统一视觉语言的展示控件：原生有范围数字输入、选项下拉、多选复选框以及可编辑数组标签。控件仍然只是暂存值的展示器；控制器保留线上表示和校验，因此重试代码列表可以继续使用逗号分隔格式，同时 UI 展示独立值。所有控件使用现有 DSW 别名 token、字段间距、焦点样式和禁用状态。

Web bundle 组合一个配置为 `config: { servers: [] }` 的设置驱动 `@deepseek-ai/dsh-mcp-client` 管理器。Host 注册 `mcp` namespace，校验按传输方式区分的条目与唯一 `serverName`，为存活名称保留 namespace，并在已提交设置变化时协调连接。API proxy 显式暴露 `mcp`；浏览器包注册顶层 MCP 导航项，提供暂存保存／放弃、stdio 与 Streamable HTTP 编辑器、OAuth 字段、键值映射、数组、超时和重连范围。OAuth 客户端密钥保持为凭据引用，绝不进入浏览器响应。

## Consequences

保存前 UI 就能表达范围和集合语义，而 Host schema 与跨字段校验仍是持久化边界的权威。未来卡片可以复用通用字段控件而不改变设置控制器协议。设置编辑只重启受影响的 MCP 连接，重复名称会显式失败，不会静默共享工具 namespace。不组合管理器的部署仍会显示不可用的 MCP 页面，而不是伪造本地配置。

## Alternatives considered

- **保留文本输入并记录语法**——否决，因为用户看不到有效范围、已选值或可移除的数组成员，每张卡片还会继续自定义解析交互。
- **只在 `cordis.yml` 中配置 MCP**——否决，因为 Web 用户无法在不重启 Host 或访问文件的情况下添加或轮换服务；静态单服务条目仍供受信任的组合使用。
- **让浏览器直接打开 MCP 传输**——否决，因为子进程、凭据、OAuth token 和工具注册都属于 Host；浏览器只写设置，管理器负责连接。

\n