# @deepseek-ai/dsh-client-ui-terminal

[English](README.md) | 中文

为 Web GUI 添加 loopback-only 交互式 shell。侧边栏底部按钮会为当前选中的 session 打开 root-scoped 终端面板；命令行和控制字符写入持久 PTY，主机返回的有界 scrollback 在浏览器中刷新。

## Model Experience

### Human-only surface

#### What the model sees

面板不增加工具、提示词段落、session event 或模型可见内容；当前选中的 `session` 只用于提供主机 `terminal registry` 所需的 `Agent` owner。

#### Token effect

无。面板只渲染用户终端状态，不发送面向模型的文本。

#### KV Cache effect

无。此包不会组装或发送 provider 请求。

## Known Limitations and Deferred Work

- 第一版面板是面向行的并使用 scrollback 轮询，不是全屏终端模拟器。
- 只有当前 Agent preset 挂载 `dsh-terminal` 与 `dsh-terminal-bash` 时才可用。
- PTY 输出只存在于进程内，并受 backend scrollback 策略限制。
