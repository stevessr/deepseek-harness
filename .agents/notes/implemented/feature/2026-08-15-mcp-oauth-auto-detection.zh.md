# Agent Note: MCP OAuth 根据 Streamable HTTP challenge 自动探测

Status: implemented

[English](2026-08-15-mcp-oauth-auto-detection.md) | 中文

## Problem

此前 MCP 设置页面要求用户先知道远程 Streamable HTTP 服务使用 OAuth，才能启用 OAuth 控件。符合标准的服务因此在用户手动填写 redirect URL 之前看起来与普通连接无异，首次认证 challenge 也会被当作普通连接失败处理。

## Decision

由 WebServer 提供的 Streamable HTTP 连接始终收到一个 MCP SDK OAuth provider，其实时 exchange 状态只保存在进程内。没有已保存的 OAuth 记录时，provider 先在没有 token 的情况下发送首个请求；只有 HTTP 返回认证 challenge 后，SDK 才开始 RFC 9728 受保护资源和 RFC 8414／OpenID discovery。因此公开服务仍然是普通连接，不会出现在 OAuth 状态卡片中。

Host 根据已绑定的 WebServer 端口生成 loopback redirect，并将本地 `serverName` 放入 `/mcp/oauth/callback`。显式的 `oauth.redirectUrl` 仍然是远程浏览器来源的覆盖项；其余 `oauth` 字段提供可选的客户端元数据、预注册 client、凭据引用或 scopes。组合了 `ctx.credentials` 时，动态注册信息与 token 集使用按服务器生成的凭据引用保存；discovery 元数据、PKCE 状态与待处理授权状态仍保留在进程内。恢复的状态会在首次网络请求前完成；授权响应省略新的 refresh token 时，token 更新会保留已有的 refresh token。自动条目会在 discovery 证明服务要求 OAuth 后，或持久记录证明端点此前已由 OAuth 管理后，加入 `ctx.mcpOAuth`。不存在或无效的记录不能作为证据，因此状态界面不会把公开端点显示成需要 OAuth。

当授权 URL 待处理时，连接 supervisor 会暂停重连预算并等待 callback。callback 在内存中完成 SDK exchange，然后唤醒一次新的连接尝试。WebUI 明确说明会自动探测 OAuth，并且只在用户显式配置客户端覆盖项时显示 OAuth 表单；标准 discovery 不再以启用复选框为前置条件。浏览器只保存已经产生授权提示的服务器名称，从而在 controller 实例之间抑制重复提示，并在服务器完成授权后清除该条目。

## Alternatives considered

- **保留启用复选框并要求 redirect URL**——否决，因为这会把协议能力变成用户猜测，并在服务器提供 discovery 元数据前就失败。
- **保存前从浏览器探测 OAuth 元数据**——否决，因为 MCP 传输、与 CORS 无关的 discovery、凭据和 callback route 都由 Host 负责；浏览器探测会重复 SDK 流程，并向客户端暴露部署细节。
- **把每个 HTTP 服务都注册到 OAuth 状态卡片**——否决，因为公开服务会被显示成需要登录。注册要求认证 challenge 产生的 discovery 状态或已有的持久 OAuth 记录。
- **授权 URL 待处理时继续重试**——否决，因为用户完成流程期间反复重连会替换 state 和授权 URL。现在 supervisor 会等待 callback。

## Consequences

WebUI 对符合标准的服务不需要 OAuth 专用输入，动态 discovery 也会在重连时复用。loopback redirect 适用于本地访问；远程访问必须设置显式 redirect URL。没有 WebServer 的组合仍支持静态请求头和显式 OAuth，但由于没有 callback carrier，无法自动进行浏览器授权。MCP 配置项依赖可写凭据服务时，OAuth client 注册信息与 token 会跨 Host 重启保留；PKCE 与待处理回调状态仍只存在于进程内。

## Testing

MCP 测试覆盖 loopback callback 生成、没有 WebServer 时的回退、只注册一次的 discovery、恢复记录注册、不存在和无效的记录、discovery 状态缓存，以及清理后的 callback／状态约定。真实 Loader 组合测试会让凭据提供方停留在加载阶段，并证明 Web manager 只在提供方激活后启动。MCP 设置组件测试和浏览器快照覆盖自动探测文案；类型检查、Host／client 构建、聚焦 MCP／UI 测试与 Web plugin-config E2E 共同保证组装路径可执行。
