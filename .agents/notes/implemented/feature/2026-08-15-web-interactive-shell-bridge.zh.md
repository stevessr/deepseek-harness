# Agent Note: Web 交互式 shell 桥接

Status: implemented

[English](2026-08-15-web-interactive-shell-bridge.md) | 中文

## Problem

持久 PTY 能力提供了由 Agent（智能体）拥有的会话和面向模型的终端工具，但 Web GUI 没有供用户打开 shell、输入内容或查看实时输出的控制路径。浏览器控制路径必须保留 PTY 所有权规则，不能把用户输入加入模型上下文，也不能把主机 shell 变成受信任局域网能力。

## Decision

现有持久 PTY 决策继续负责会话身份、后端生命周期、面向行的行为以及延后的全屏终端能力（见[持久 PTY 会话](2026-07-16-persistent-pty-sessions.md)）。Web 扩展增加两个包角色：

- `@deepseek-ai/dsh-terminal-web` 注册仅允许 loopback 的 `/terminal` 通用 Connection RPC 通道，提供 `open`、`write`、`read`、`signal`、`close` 和 `list`。每个请求解析存活的当前 session `Agent`，通过 `agentPresets.serviceFor` 获取该 Agent 作用域内的 `terminals` 服务，再由 `TerminalSessionService` 执行精确 owner 校验。
- `@deepseek-ai/dsh-client-ui-terminal` 通过 slots 提供侧边栏底部操作和 root shell overlay。两个入口共享一个 root store。面板写入原始 UTF-8 输入，以回车提交命令行，以控制字符发送 Ctrl-C，并每 500 ms 轮询有界 scrollback。

标准 Agent preset 在隔离的 `persistent-shell` group 中挂载 `dsh-terminal` 与 `dsh-terminal-bash`，因此选中的 Web session 具有按 owner 隔离的 PTY 注册表。基础 host 层仍将 PTY 支持保持为可选能力。用户终端输入和输出属于 UI 状态，不是 session event，也不会成为模型可见上下文。

面向模型的持久 Bash consumer 保持自己的面向行协议。结果提示会说明任意命令输出被截断，而不假设输出来自可搜索文件；超时诊断不会推断内存不足；每次调用还可以提供覆盖插件默认值的正数 `timeoutMs`。

## Alternatives considered

**增加 `terminal.*` ApiProxy domain。** 本扩展不采用它，因为需要同步修改中心 API schema、dispatch table、client interface、fixtures 和生成映射。通用 Connection RPC 已经为扩展通道提供 endpoint 校验、关联、路由清理和 authority 选择。

**使用共享 WebSocket downlink 传输原始 PTY 字节。** 延后采用，因为 runtime 拥有唯一的 stream sink，而第一版用户面板只需要有界 scrollback。轮询不改变现有 frame union，并明确保留输出的上限。

**允许受信任局域网 authority 使用桥接。** 拒绝，因为桥接会执行主机命令，而 trusted-host 列表是 DNS rebinding 防护，不是认证。终端通道保持 loopback-only。

**加入 xterm.js、resize 和全屏应用支持。** 延后，因为当前 PTY 约定是面向行的，仓库没有终端模拟器依赖，resize 与 alternate-screen 语义还需要独立的所有权和传输决策。

## Consequences

只有当前选中的存活 session 且其 Agent preset 提供 PTY backend 时，Web GUI 才能打开持久 shell。scrollback 更新存在轮询延迟，并可能在有界 backend 缓冲区滚动后丢失。PTY 状态只存在于进程内，并随 Agent scope 关闭。浏览器不会通过 LAN 获得原始主机 shell 通道，同时本地用户获得了与模型日志和工具结果分离的直接用户输入路径。

通用 RPC 选择使普通 API roster 保持不变，并让桥接可以通过普通 Cordis effect disposal 移除。共享 UI store 能在 slot remount 后保留状态，但不会把 PTY 变成浏览器拥有的 singleton。

## Testing

PTY service 和本地 backend 测试覆盖原始写入、串行化、活动 send 排斥、写入失败后的恢复以及 closing/exited 状态。`terminal-web` 测试覆盖 loopback 注册、完整 RPC 生命周期、非法 payload、外部 owner 和未知 terminal id。`ui-terminal` 测试覆盖真实 slot 注册与清理、双语文案、controller 状态转换、轮询、命令提交、中断、关闭和错误渲染。

## Related

- [持久 PTY 会话](2026-07-16-persistent-pty-sessions.md)：记录按 owner 隔离的 PTY 语义和延后的终端行为。
- [Web terminal card](2026-07-28-web-terminal-card.md)：记录模型工具结果的展示，与本用户控制的 PTY 面板分离。
