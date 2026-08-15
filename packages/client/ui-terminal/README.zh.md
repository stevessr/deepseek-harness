# @deepseek-ai/dsh-client-ui-terminal

[English](README.md) | 中文

为 Web GUI 添加 loopback-only 交互式 shell。侧边栏底部按钮会为当前选中的 session 打开 root-scoped Ghostty Web 终端；浏览器解析 PTY 原始输出，键盘数据即时写入，主机保留有界且可按 cursor 读取的输出用于恢复。

## Model Experience

### Human-only surface

#### What the model sees

面板不增加工具、提示词段落、session event 或模型可见内容；当前选中的 `session` 只用于提供主机 `terminal registry` 所需的 `Agent` owner。

#### Token effect

无。面板只渲染用户终端状态，不发送面向模型的文本。

#### KV Cache effect

无。此包不会组装或发送 provider 请求。

## Known Limitations and Deferred Work

- 浏览器通过基于 cursor 的 loopback 轮询更新，而不是双工 WebSocket；短暂断连可能报告保留输出缺口并重置模拟器视图。
- 只有当前 Agent preset 挂载 `dsh-terminal` 与 `dsh-terminal-bash` 时才可用；不支持 PTY resize 的 provider 无法响应浏览器视口变化。
- PTY 输出只存在于进程内，并受 backend scrollback 策略限制。
