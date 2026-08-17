# Agent Note: 隧道上经 Cloudflare Access 认证的远程管理

Status: implemented

[English](2026-08-16-cloudflare-access-remote-management.md) | 中文

## 问题

Web GUI 宿主把每个偏管理性质的 `/api` 方法——`settings.*`、`credentials.*`、`mcp.oauth`、`mcp.reconnect`、`mcp.logout`、`mcp.setToolEnabled`、`agentPreset.read`、`agentPreset.copy`、`agentPreset.remove`、`llm.discoverModels`——钉死在回环 authority 上，因为 `settings.describe` 读取每个已暴露 namespace 的配置，`credentials.describe` 报告任意环境变量名是否已配置及其来源，而 `llm.discoverModels` 会让主机对调用方指定的 URL 发起 GET。它们是任何匿名调用方都不该触达的侦察与主机侧动作。在此变更之前，逃离回环的唯一出路是不存在：以 `dsh web --host 0.0.0.0 --trusted-host dsh.stevessr.eu.org` 启动隧道的运营者会看到普通 `/api` 调用通过 Host 栅栏，但每个特权 POST 返回 `403 forbidden`，而模型目录、配额等其他普通面工作正常，管理面却死了。栅栏与管理钉定各自单独来看都是对的；缺失的是一个认证通道，让受信任的远程身份能触达管理面，却不把它向任何能解析隧道主机名的人放开。

## 决策

特权方法清单拆成两个 authority 类：

- **仅回环方法**（`host.pickDirectory`、`host.openPath`、`settings.openDocument`、`agentPreset.openDocument`）——宿主机上的原生桌面动作；管理来源并不改变隧道浏览器无法点击本地文件对话框这一事实。
- **管理方法**——上述特权清单的其余部分——在请求为回环（回环本身已不可破坏）**或**针对 `trustedHosts` 通过同一道 Host 栅栏**且**授权器接受所声明身份时，到达桥接。

`isManagementRequestAuthorized` 只在 Host 栅栏已绑定请求之后才运行授权器；授权器失败时关闭（任何 JWT 错误都返回 false，不泄露细节），而没有配置 `cloudflareAccess` 的部署保持原有的仅回环行为，因此普通本地启动既无所得也无所失。

配置了授权器时，宿主在已服务的 index 中注入 `<meta name="dsh-management-auth" content="cloudflare-access">`，wire 客户端发布 `canManageHost: isLoopback || hasRemoteManagement`，从该 meta 读取。设置页改用 `canManageHost` 而非 `isLoopback`，因此持有有效 Access 会话的隧道浏览器能写入设置与凭据，而没有的隧道浏览器则渲染为只读——与主机侧门禁对称，而非第二真源。

`apps/web/index.html` 中的 manifest（元数据清单）链接携带 `crossorigin="use-credentials"`，使浏览器在 Cloudflare Access 把 manifest 重定向到登录挑战时带上其 Access 会话 cookie，修复了被 CORS 阻断的 manifest 重定向所暴露的跨源凭据重新投递问题。

Web 命令行提供方新增 `--cloudflare-access-team` 与 `--cloudflare-access-audience` flag，以及 `DSH_CLOUDFLARE_ACCESS_TEAM` / `DSH_CLOUDFLARE_ACCESS_AUDIENCE` 环境变量回退，由 `resolveCloudflareAccess` 按单一优先级解析：flag 对胜过环境变量对；任何部分或混合来源的配置都在服务发布之前经 `program.error` 大声失败，与既有"配置错误大声失败"规则一致。

解析出的身份从 `webStartup` 经 `webRuntime` 胶水行（`resolveLanTrust` 在绑定派生的 LAN 信任快照旁原样透传 `cloudflareAccess`）流入 `connection` 行的 `cloudflareAccess` 配置，由 `dsh-client-connection` 插件读取以构建授权器。普通回环启动在每一层都让该字段缺席，因此授权器永不挂载。

## 曾考虑的替代方案

### 为何不放宽 trustedHosts 来授权管理？

`trustedHosts` 条目是 DNS rebinding 防护，不是认证边界；它自己的注释也是这么说的。通过列出隧道主机来经隧道授权 `settings.describe`，会把侦察（每个设置 namespace）与主机侧 fetch（`llm.discoverModels`）交给任何能解析 `dsh.stevessr.eu.org` 的人。授权器的存在正是为了堵住那个洞，而非把栅栏放宽成第二道。

### 为何不只交付 flag（无环境变量回退）？

隧道部署通常由 systemd unit 或已导出 `DSH_*` 值的 shell rc 启动；在每次 `dsh web` 调用上拼写出团队与 audience 会邀请运行中服务与隧道配置里钉死的 Access 应用之间发生漂移。环境变量对是既有 `DSH_PERMISSION_MODE` / `DSH_TELEMETRY_MODE` 组合 seam 的可选等价物，而 flag 仍胜过它，因此历史与 `--help` 保持正当。

### 为何不用通用 bearer token 认证层？

token 的签发、存储、轮换与撤销是真实的产品面；Cloudflare Access 已拥有该隧道的身份、设备姿态与审计。复用其 JWT 断言让主机保持无状态（无用户存储、无会话表），并把校验面收敛为针对轮换 JWKS 的一次签名校验。

### 为何有了管理认证仍把原生桌面方法保持仅回环？

`host.openPath` 与 `openDocument` 预设驱动宿主进程拥有的桌面；隧道浏览器无法与原生文件选择器或已启动的编辑器交互，而授权该调用会让远程用户弹出一个无人应答的原生对话框。回环钉定反映的是通道，而非信任级别。

## 后果

想要管理面的隧道部署以两个 flag（或两个环境变量）设为一个守护隧道主机名的 Cloudflare Access 应用启动，并配置隧道出口或 Cloudflare Access 把 `Cf-Access-Jwt-Assertion` 与会话 cookie 转发到源站。普通方法保持原行为；经回环可达的管理方法保持原行为；经可信主机可达的管理方法在没有有效断言时返回 403。没有 `cloudflareAccess` 的部署在行为上与之前逐字节一致，因此本地 `dsh web` 启动不受影响。

浏览器加载 manifest 现在带上 `crossorigin="use-credentials`; 在 Cloudflare Access 下，manifest 携带会话 cookie 获取，因此重定向进入 Access 登录挑战与页面自身会话一致。PWA 安装元数据其余部分不变。

connection 行 `cloudflareAccess` 配置中的 `authorization` flag 是部署在提交时唯一要求的身份断言；配置错误在加载时（畸形的 team 域或 audience）或请求时（无效、过期或错误签发方的断言）失败，从不静默。

## 测试

`packages/client/connection/tests/cloudflare-access.host.spec.ts` 覆盖授权器：配置签发方与 audience 的当前断言被接受；缺失、畸形、错误签发方、错误 audience 与过期的断言失败关闭；Node 风格头与 Fetch 风格头都生效；畸形的部署身份（`teamDomain` 不是裸 `*.cloudflareaccess.com`、空或带空白的 `audience`）在构造时抛错。

`packages/client/connection/tests/node-half.host.spec.ts` 的 "accepts verified Access identity for management but keeps native desktop methods on loopback" 用打桩的 JWKS 挂载栅栏，断言 `dsh-management-auth` meta 注入、`settings.describe` 无断言时 403 而有有效断言时 200（来自空 proxy 的 404），以及 `host.openPath` 即使有有效断言也保持 403。

`packages/bundle/web-app/tests/startup.spec.ts` 覆盖 flag 对、环境变量对、flag 胜过环境变量、仅 flag 与仅环境变量的部分对拒绝，以及混合来源（flag 团队 + 环境 audience）拒绝。`apps/web/tests/pwa-manifest.e2e.ts` 钉定已构建 `index.html` 上的 `crossorigin="use-credentials"` 属性。
