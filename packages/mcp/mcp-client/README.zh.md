# @deepseek-ai/dsh-mcp-client

[English](README.md) | 中文

MCP 客户端桥接插件：连接外部 [Model Context Protocol](https://modelcontextprotocol.io/) 服务器，把它们的工具注册到 `ctx.tools`，使模型能够通过服务器限定名称（`mcp__<serverName>__<rawName>`）将其作为原生工具使用。静态部署可以每个插件条目声明一个服务；Web bundle 还会组合一个设置驱动的管理器，用于配置**设置 → MCP**中的服务。

## 用法

`cordis.yml` 中每个 MCP 服务器使用一个插件实例：

```yaml
- id: mcp-github
  name: '@deepseek-ai/dsh-mcp-client'
  config:
    serverName: github
    transport: stdio
    command: npx
    args: ['-y', '@modelcontextprotocol/server-github']
    env:
      GITHUB_TOKEN: !!js process.env.GITHUB_TOKEN

- id: mcp-web
  name: '@deepseek-ai/dsh-mcp-client'
  config:
    serverName: web
    transport: streamable-http
    url: http://localhost:3000/mcp
    headers:
      Authorization: !!js '`Bearer ${process.env.MCP_TOKEN}`'
```

模型会看到 `mcp__github__create_issue`、`mcp__web__search` 等工具，这与 Claude Code 和 Codex 使用的服务器限定形状相同。HMR（热模块替换）支持热替换：编辑配置项会触发断开 + 重新连接，无需重启进程；`serverName` 不变时会生成完全相同的工具名称。

设置驱动的管理器使用 `ManagedMcpServerConfig` 条目：与静态组合相同的传输字段，但不含 `oauth`。WebUI 保存列表后，会在不重启 Host 的情况下协调新增、修改和删除的连接。只有组合了 settings 服务时，管理器才会注册 `mcp` 设置 namespace；空列表仍会加载管理器，但不会打开连接。

## 配置

| 字段 | 传输 | 必填 | 描述 |
|---|---|---|---|
| `transport` | 两者 | 是 | `"stdio"` 或 `"streamable-http"` |
| `serverName` | 两者 | 是 | 该服务器面向模型工具名称的 namespace；`[A-Za-z0-9_-]{1,32}`，在存活实例中唯一 |
| `command` | stdio | 是 | 要 spawn 的可执行文件 |
| `args` | stdio | 否 | 传给命令的参数 |
| `env` | stdio | 否 | 合并到已清理环境中的额外环境变量 |
| `cwd` | stdio | 否 | 子进程工作目录 |
| `url` | http | 是 | MCP 服务器 URL |
| `headers` | http | 否 | 额外标头（例如认证 token） |
| `oauth` | 仅静态 http | 否 | 可选静态客户端元数据；存在 WebServer 时，收到 HTTP 认证 challenge 后会自动探测 OAuth，设置驱动条目会拒绝此字段 |
| `toolCallTimeoutMs` | 两者 | 否 | 每次 `callTool` 调用的超时（默认 60000） |
| `failOnStartupError` | 两者 | 否 | 初始连接或工具同步失败时拒绝插件激活（默认 `false`） |
| `reconnect.enabled` | 两者 | 否 | 连接丢失后自动重新连接（默认 `true`） |
| `reconnect.initialDelayMs` | 两者 | 否 | 首次重连延迟（毫秒）；每次连续失败尝试翻倍（默认 500） |
| `reconnect.maxDelayMs` | 两者 | 否 | 退避上限（毫秒）；同时也是重置尝试预算所需的正常运行时长（默认 30000） |
| `reconnect.maxAttempts` | 两者 | 否 | 每次中断期间连续失败尝试次数上限，超出后彻底放弃（默认 10） |

设置驱动的组合使用 `config: { servers: [] }`。WebUI 会写入完整的 `servers` 数组；每个条目使用上表中除 `oauth` 外的传输字段及重连选项。静态单服务条目与管理器形式在一个插件条目中互斥。

## 工具命名

每个 MCP 工具都有两个名称：通过 `tools/call` 在协议上传送的原始 MCP 名称，以及公开名称 `mcp__<serverName>__<rawName>`，后者注册到 `ctx.tools`。公开名称会规范化为 DeepSeek 函数名称约定（64 个字符、`[A-Za-z0-9_-]`）；如果替换或截断改变名称，就会追加 `(serverName, rawName)` 的确定性 12 位十六进制 hash，确保不同工具绝不会折叠为同一个名称。名称是 `(serverName, rawName)` 的纯函数：连接顺序、重新同步和其他服务器永远不会重命名工具。

- 发布相同原始名称（例如 `search`）的两个服务器会在各自 namespace 下共存。
- 存活实例中的重复 `serverName` 会使后加载的插件实例失败。
- 服务器在工具列表中两次列出同一工具名称时，该列表会作为无效工具列表被拒绝。
- 外部注册抢占该服务器 namespace 时，会回滚整个世代（绝不保留部分集合），并明确报错。

## 行为

- 连接时：插件激活会等待 `listTools()`，并在组合开始首个轮次前通过 `ctx.tools.register()` 以公开名称注册每个工具。具备 OAuth 能力的 HTTP 连接则会立即注册 supervisor，并在后台继续发现或等待用户授权，因此待完成的 OAuth 绝不会阻断 Host 或 Web UI 激活。初始连接、发现或注册失败始终会记录日志；非 OAuth 激活在 `failOnStartupError` 为 true 时会被拒绝，否则插件仍会激活但不注册工具。
- 监听 `notifications/tools/list_changed` → 重新同步；获取阶段失败时保留上一世代的注册，注册冲突则会回滚本次尝试的世代，并且不保留该服务器的任何工具。
- 工具执行：`client.callTool({ name: rawName, arguments }, { signal })`，支持超时 + 中止；公开名称绝不会发给服务器。
- 规范成功值是 `{ content: JsonValue[], structuredContent? }`；完整的 JSON MCP 块会保留给编程调用方。受支持且已声明的 `outputSchema` 会验证 `structuredContent`；不受支持的 schema 词汇会回退为不受约束的 `JsonValue`。
- Native／模型渲染保留现有文本投影：文本块以换行连接，图片、音频、资源和不受支持的块会变成占位符。
- 断开／崩溃时：supervisor 以指数退避（`reconnect.initialDelayMs` 逐次翻倍，上限 `reconnect.maxDelayMs`）重启原始服务器配置，成功后重新执行发现——恢复的世代会替换前一个，因此工具既不会重复也不会泄漏。中断期间最后一个正常世代保持注册；针对它的调用在恢复前会失败。
- 重连按中断预算控制：连续失败达到 `reconnect.maxAttempts` 次后，该服务器的工具会被注销，重连停止，直到 HMR 重载或重启 Host。受 OAuth 管理的 HTTP 服务器还会暴露 WebUI 手动重连控件，它会重置预算并启动新世代，不会改动设置。连接存活超过 `maxDelayMs` 会重置预算，因此偶尔崩溃的服务器可以无限恢复，而崩溃循环的服务器——即使短暂连接成功——仍会耗尽上限而非永远重启。
- 重连状态在日志中对用户可见：reconnecting（warn，含尝试次数和延迟）、recovered（info）、最终失败和 disabled-loss（error）。dispose（资源释放）会取消任何待执行的重连。设置 `reconnect.enabled: false` 时，连接丢失后工具保持注册但调用失败，直到重载——即手动恢复行为。

## 消费的服务

| 服务 | 用途 |
|---|---|
| `ctx.tools` | 注册／注销 MCP 工具 |
| `ctx.settings` | 可选地加载并监听设置驱动的服务器列表 |
| `ctx.webServer` | 可选地承载自动 OAuth redirect 与 callback |
| `ctx.credentials` | 可选地解析 client secret 并持久化 OAuth 注册信息与 token；Web 组合包会在启动 MCP manager 前要求该服务就绪 |

## Streamable HTTP 的 OAuth 2.0

每个 Streamable HTTP 连接在存在 WebServer 时都会自动探测 OAuth。没有已保存状态时，MCP SDK 先在没有 token 的情况下发送首个请求，只有服务器返回认证 challenge 后才开始 RFC 9728／RFC 8414 discovery，因此公开服务不需要手动勾选 OAuth。存在已保存状态时，注册信息与 token 会在首次网络请求前完成加载，恢复的自动 OAuth 服务也会立即在管理界面显示为已授权。自动生成的回调地址是 `http://127.0.0.1:<绑定端口>/mcp/oauth/callback?serverName=<名称>`。静态组合可用 `oauth` 提供回调 URL、client 名称、预注册 client ID、client secret 的凭据引用和 scopes；设置驱动的管理器会拒绝该字段，自定义 MCP 页面也没有 OAuth 覆盖项控件。secret reference 必须同时配置 client ID，并通过 `ctx.credentials` 解析；动态 client 注册信息与 token 集会使用按服务器生成的凭据引用写入凭据存储，而 discovery 状态与 PKCE 只保存在进程内。交付的 Web profile 默认等待凭据提供方，并将这些记录持久化到 `$DSH_HOME/.credentials.yaml`。需要持久登录的自定义组合必须组合一个可写的凭据提供方，并在 MCP 配置项的 `inject` 列表中声明 `credentials`；没有该服务时，OAuth 状态只保存在进程内，Host 重启后需要重新授权。授权服务器省略新的 refresh token 时，access token 更新会保留已有的 refresh token。静态 `headers` 仍受支持，并会与 OAuth 请求一起发送。具备 OAuth 能力的 HTTP 激活不论 `failOnStartupError` 取值都会延后等待状态，使 Host 与 Web UI 可在发现或授权待完成期间加载。

按 effect 作用域注册的回调地址是 `/mcp/oauth/callback`。它要求授权 code 与匹配的 OAuth state，并接受可选的 server 名称；省略名称时必须恰好完成一个待处理流程，然后唤醒连接 supervisor 重连。Host 在内部完成该回调；浏览器绝不会提交授权 code。发现确认某台 OAuth 服务器后，其"插件配置"卡片可打开或复制待处理授权 URL、请求手动重连，以及启用或停用最近一次成功同步中的工具。工具选择只保存在进程内，在连接释放或 Host 重启时重置。回调响应是固定文本，使用 `no-store` 缓存，并且绝不会回显 code、token、verifier 或 client secret。没有存活的 OAuth HTTP client 时，可选 Host bridge 与卡片会干净地隐藏。

当 WebUI 通过隧道主机名而非回环访问时，回调 URL 必须跟随该主机名，否则授权服务器会把用户浏览器重定向到 `127.0.0.1`，而该地址无法到达 Host 进程。卡片在每次登录与手动重连时把浏览器页面 origin 作为 `publicOrigin` 一并发送；Host 据此把下一次尝试的回调 URL 重新派生为 `<publicOrigin>/mcp/oauth/callback?serverName=<名称>`。授权服务器仍需将该 URL 列入允许的回调 URI。

## 模型体验

### 已发现的 MCP 工具

#### 模型看到的内容

初始发现成功后，每个已启用的 MCP 工具都会显示为名为 `mcp__<serverName>__<rawName>`（或其确定性规范化形式）的原生工具，并携带服务器提供的描述和输入 schema。成功的重新同步——包括自动重连后的同步——会替换整个世代；对插件执行 dispose（资源释放）或重连预算耗尽会移除该世代。OAuth 卡片可在不改动服务配置的情况下停用一个已同步工具；重新启用会重新同步当前世代。

#### Token 影响

工具注册期间，每次请求都会承担数据相关的 schema 成本。重新同步会替换而非累积 schema，服务器限定名称也会为每个工具定义和调用增加 token。

#### KV Cache 影响

只要已发现工具集合及其 schema 不变，前缀就保持稳定。增加、移除、重命名或更改工具的重新同步会替换定义，并可能使从第一个变化的 schema token 起的复用失效；恢复了未变列表的重连会生成完全相同的定义，前缀保持稳定。

### 工具调用历史与结果

#### 模型看到的内容

公开工具名称和 JSON 参数会保留在 assistant 历史中。文本结果块会以换行连接为一个保留的 Native 文本结果；图片、音频、资源和不受支持的块在其中变为简短占位符。它们的完整 JSON 块及可选结构化内容保留在执行局部的规范值中；MCP `isError` 会通过注册表的错误路径拒绝调用。

#### Token 影响

参数和映射后的文本会保留到压缩（compaction）发生时。二进制与资源载荷会被丢弃，而不会加入上下文。

#### KV Cache 影响

仅追加；新可见内容位于可复用请求前缀之后，不会使现有 KV-cache 条目失效。

## 已知限制与暂缓事项

- **只桥接 MCP 的工具能力**：资源和提示词没有 harness 消费接口，暂缓实现。
- **启动超时继承自 MCP SDK**：DSH 尚未公开连接／发现超时。每次 initialize 请求或分页 `tools/list` 请求都使用 SDK 默认的 60 秒，因此无响应的非 OAuth 服务或 cursor chain 可能延迟激活，任何服务的初始同步都可能延迟 teardown；具备 OAuth 能力的 HTTP 服务会延后激活等待状态。
- **重连在传输关闭时触发**：崩溃的 stdio 子进程会触发重连；Streamable HTTP 失败通过每次请求以及 SDK 传输自身的 SSE（Server-Sent Events）流恢复机制暴露，因此不可达的 HTTP 服务器会按调用重试，而非由 supervisor 重新 spawn。
- **Native 非文本渲染有损**：图片、音频与资源载荷在模型上下文中会变成占位符，即使执行局部的规范值保留了其 JSON 块。更丰富的 Native 多媒体投影暂缓实现。
- **不强制执行不受支持的 MCP 输出 schema**：已声明 schema 使用 harness 子集之外的词汇时，`structuredContent` 会回退到 `JsonValue`。
