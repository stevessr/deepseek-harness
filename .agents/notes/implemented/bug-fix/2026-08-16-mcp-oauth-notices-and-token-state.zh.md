# Agent Note: MCP OAuth 提示与持久化 token 状态

Status: implemented

[English](2026-08-16-mcp-oauth-notices-and-token-state.md) | 中文

## Problem

WebUI 会在设置页面之外轮询 MCP 状态。controller 被重新创建时，内存中的提示集合会重置，因此同一台未登录服务器可能在每次 controller 挂载时产生相同的授权通知。凭据驱动的 OAuth 状态也会异步加载；在加载完成前暴露待处理 URL，会让有效的已保存会话看起来像未登录。token 刷新响应可能省略新的 refresh token，若原样替换持久化集合，就会丢失下一次刷新所需的凭据。

## Decision

`McpOAuthCardController` 只在浏览器 local storage 中保存已经产生授权通知的服务器名称，并使用带版本的 key。存储适配器是尽力而为的；浏览器存储不可用时，controller 继续使用内存集合。成功的状态读取会移除已授权、非 OAuth、没有 URL 或已移除服务器的名称，因此后续授权周期可以再次提示。这与全局横幅互补，同时让 OAuth secret 留在 Host 内。

`McpOAuthProvider` 会在凭据驱动的状态加载完成前隐藏授权 URL。凭据存储使用按服务器生成的引用保存动态 client 注册信息与 token 集；`saveTokens` 将新集合与当前集合合并，当新响应省略 refresh token 时保留已有值。连接 supervisor 会在创建首个 MCP client 前等待恢复完成，并将已有的有效记录——包括登出后的空记录——视为自动探测端点由 OAuth 管理的证据。不存在或无效的记录不会创建 OAuth 状态项。PKCE、待处理 callback 状态和 discovery 元数据仍然只存在于进程内。自动探测流程和 callback 归属继续遵循 [MCP OAuth 自动探测说明](../feature/2026-08-15-mcp-oauth-auto-detection.md)。

## Alternatives considered

- **只在内存中去重提示**——否决，因为 controller 的生命周期短于浏览器会话，不能代表用户是否已经看到提示。
- **移除瞬时通知，只依赖横幅**——否决，因为横幅虽然持久显示，却不能提供在任意页面触达用户所使用的通知中心信号。
- **在浏览器存储或 session log 中保存 OAuth token**——否决，因为 token 与动态 client secret 属于 Host 凭据服务，不属于浏览器可读或模型可见的存储。
- **严格按响应原样替换 token 集**——否决，因为 OAuth 刷新响应可能省略 `refresh_token`，而已有 token 仍然是后续刷新的有效凭据。

## Consequences

一个待处理 MCP 服务器在浏览器存储生命周期内最多产生一次授权通知，并会在授权完成或服务器移除后重新具备提示资格。存储失败不会阻塞状态轮询或授权。交付的 Web profile 会让设置驱动的 MCP manager 依赖凭据提供方，因此提供方默认加载 `$DSH_HOME/.credentials.yaml` 完成后，连接才会捕获持久 OAuth 存储。自定义组合在 MCP 配置项依赖可写凭据服务时获得相同的重启持久化；没有该服务的组合继续使用进程内回退行为。

## Testing

client controller 测试覆盖 controller 实例之间的提示持久化以及授权完成后的清理。MCP 测试覆盖恢复期间隐藏状态、凭据驱动的重启、已恢复和不存在的自动 OAuth 记录、access token 更新时保留 refresh token、登出清理、无效状态清理以及不含 secret 的 API 状态。真实 Loader 组合测试证明 MCP manager 会保持待处理，直到凭据提供方激活；Web 组合包测试解析交付的 patch 以固定该依赖。
