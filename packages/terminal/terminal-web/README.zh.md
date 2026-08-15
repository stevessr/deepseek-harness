# @deepseek-ai/dsh-terminal-web

[English](README.md) | 中文

这是浏览器交互式 PTY 的 loopback-only 桥接插件。它通过 `ctx.connection` 提供小型 JSON RPC 通道，并把所有权留在 `@deepseek-ai/dsh-terminal`：每个请求都携带一个存活 Agent session，打开、读取、写入、发送信号和关闭操作均由终端注册表执行精确 owner 校验。

浏览器界面是面向行的终端并轮询有界 scrollback。它不会向受信任的局域网 authority 暴露主机 shell，不持久化 PTY 数据，也不宣称支持全屏终端模拟。

## Model Experience

### Human-only bridge

#### What the model sees

桥接不增加工具、提示词或模型可见上下文；交互式 shell 输入属于用户界面操作，不写入 `Agent` session log。

#### Token effect

无。桥接传输用户终端状态，不发送面向模型的文本。

#### KV Cache effect

无；此包不会组装或发送 provider 请求。

## Known Limitations and Deferred Work

- 桥接仅允许 loopback，并且当前 session 的 Agent preset 必须挂载 PTY backend。
- 第一版浏览器界面使用有界 scrollback 轮询，而不是双向字节流和完整终端模拟器。
- PTY 状态只存在于进程内，主机退出后会丢失。
