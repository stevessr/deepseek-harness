# Agent Note: WebUI 通知 MCP OAuth 授权要求

Status: implemented

[English](2026-08-15-webui-oauth-notifications.md) | 中文

## Problem

MCP OAuth 自动探测发生在 Host，但 OAuth 卡片位于设置页面，且只有该页面打开时才会刷新，因此用户可能错过状态变化。浏览器需要不依赖当前页面的全局通知。

## Decision

布局插件拥有进程内的 `ctx.notifications` 队列。它提供不可变快照、订阅、严重性等级和移除操作；AppFrame 通过共享 Toast 原子一次消费一条通知，使排队消息保持可读并统一使用外壳的固定横幅位置。生产方传入已经本地化的文本，凭据和授权 code 不会进入队列。

MCP 设置控制器在浏览器插件启用期间轮询清理后的 OAuth 状态接口。Host 首次报告未授权服务器时，控制器发出 warning 通知；重复轮询会去重，服务器授权成功或接口不可用时会清除记录，之后再次需要授权会重新通知。通知会显示服务器名称，并提示用户打开 MCP OAuth 卡片。

## Alternatives considered

- **只在 `McpOAuthCard` 内渲染通知**——否决，因为设置页面之外不会挂载该卡片。
- **使用会话 composer 通知**——否决，因为 OAuth 授权属于 Host 全局状态，不应依赖当前会话。
- **在通知表层前先增加新的 WebSocket 事件**——否决，因为现有清理后的状态接口已经携带所需状态；短轮询无需新增 wire 事件即可部署。

## Consequences

用户在 Chat 等外壳页面也能看到 OAuth 要求，设置卡片仍然负责打开授权 URL 或提交 callback code。设置插件挂载期间浏览器每 2.5 秒发起一次轻量状态请求；卸载时会取消定时器并忽略正在完成的请求。通知文本由设置插件在入队前解析，因此跟随当前语言。

## Testing

布局测试覆盖队列快照、移除和 AppFrame Toast 渲染。MCP 控制器测试覆盖只通知一次、重复轮询去重以及授权后再次触发。设置 apply 和 section 测试继续覆盖卡片与服务注入路径。布局与设置项目的聚焦类型检查通过。
