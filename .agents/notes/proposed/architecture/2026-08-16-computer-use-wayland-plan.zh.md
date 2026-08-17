# Agent Note: 拟议的 Wayland 计算机使用能力

Status: proposed

[English](2026-08-16-computer-use-wayland-plan.md) | 中文

## 问题

DeepSeek Harness 在 Wayland 宿主上没有截屏与输入注入能力。agent 无法看到屏幕内容，也无法驱动 GUI，因此任何需要桌面交互的任务都落在 harness 之外。在投入实现之前，需要先验证 Wayland 的截屏与输入机制能否安全承载这种能力，并定义它作为类似 `web/` 或 `lsp/` 的一等可选能力发布所需的 package seam、工具约定与构建约束。本说明是可行性研究与拟议集成形态，尚未实现。

## 提案

### 可行性评估

世界状态捕获（截屏）：经 `grim` 配合 shell/subprocess 执行可实现全帧或区域截屏。xdg-desktop-portal ScreenCast 路径在 GNOME 与 Sway/KDE 上可行，但不太适合无头自动化，因为 portal 可能提示确认。合成器特定 IPC 层（例如 Sway 的 `swaymsg`、KDE 的 `kdotool`）不够通用，无法用单一 provider 覆盖。

输入注入：对于暴露 `virtual-keyboard` 的合成器，经 `wtype` 的键盘输入是最安全的「纯 Wayland」路径。鼠标模拟更难——Wayland 事件模型是 widget 海洋，而非 X11 的全局指针 warp+click；`wtype` 无法做指针。`ydotool` 在 uinput 层绕过合成器，因此在 GNOME/KDE/Sway 上都能工作，但需要 root 级权限与一个长驻 `ydotoold` daemon。没有 `ydotool` 的鼠标自动化需要合成器特定扩展。

结论：屏幕捕获直接了当。在任意 Wayland 合成器上确定性的鼠标+键盘自动化目前没有通用方案；provider 层必须按会话选择最佳可用 backend，并在所请求动作的 backend 不可用时大声失败。

### DSH 集成面

在 `packages/desktop/` 下新增一个 `desktop` 能力族，以 `packages/web/` 与 `packages/lsp/` 为模板。

```
packages/desktop/
  desktop/          Service Definition (`ctx.desktop`)
  desktop-local/    Local provider over subprocess + shell env
  desktop-remote/   (deferred) E2B or SSH remote runtime
  tool-desktop/     Model-facing tools
```

无需改动 `agent-loop`、`session` 或 `core` 包；该 seam 注册自己的 `ctx.desktop` 服务与模型工具，与 `ctx.web` 完全一致。

拟议的 Service Definition（由 `packages/desktop/desktop/src/index.ts` 拥有）：带品牌的会话 id（`DesktopSessionId`）、截屏与输入 backend 的 provider 注册、每会话绑定到一个显示服务器（默认 Wayland；可能 X11 回退），以及枚举可用能力使消费方能在执行之前拒绝不支持的操作。

拟议词汇表（初始）：

```ts
type DesktopCaptureBackend = 'grim' | 'portal' | 'x11-legacy'
type DesktopInputBackend = 'wtype' | 'ydotool' | 'x11-legacy'
type DesktopPointerButton = 'left' | 'right' | 'middle'

interface DesktopRegion {
  x: number
  y: number
  width: number
  height: number
}

interface DesktopCaptureRequest {
  region?: DesktopRegion
  format?: 'png' | 'jpeg'
  maxBytes?: number
}

interface DesktopCaptureResult {
  mimeType: string
  bytes: number
}

interface DesktopTypeRequest {
  text: string
}

interface DesktopKeyRequest {
  keys: Array<{ key: string; pressed: boolean }>
}

interface DesktopPointerRequest {
  x: number
  y: number
  button?: DesktopPointerButton
  clickCount?: number
}
```

本地 provider（`desktop-local`）委托给 `ctx.subprocess.spawn()` 运行 `grim`、`wtype`、`ydotool`，`ctx.shell` 收集环境（`DSH_*`），`ctx.fs` 仅用于捕获超出内存预算时的可选 spill 文件。挂载时即时能力探测：检查哪些二进制存在、哪些 `$XDG_RUNTIME_DIR`/wayland socket 存在，以及 `ydotoold` 是否可达；注册一个组合 `DesktopProvider` 暴露可用的捕获+输入组合；不强制任何单一 backend，由消费方查询。

面向模型的工具（`tool-desktop`）拟议：

| 工具 | 参数 | 描述 |
|---|---|---|
| `desktop_capture_screen` | `format?`、`maxBytes?` | 将主 Wayland 输出捕获为图像字节。 |
| `desktop_capture_region` | `x`、`y`、`width`、`height`、`format?` | 捕获一个合成器布局区域。 |
| `desktop_type` | `text` | 经活动键盘 backend 键入文本。 |
| `desktop_key` | `key` | 按下/释放一个键（例如 Return、Escape）。 |
| `desktop_pointer_move` | `x`、`y` | 移动指针；backend 无法合成指针事件时大声报错。 |
| `desktop_pointer_click` | `x`、`y`、`button?`、`count?` | 移动并点击；指针 backend 不可用时大声报错。 |

工具不直接与 provider 对话；它们经由 `ctx.desktop`，因此与任何其他消费方共享相同的 env、沙箱与 signal 语义。`defineTool` 的 `output.schema` 返回 `{ mimeType, bytes, width?, height?, readable? }` 或等价物；通用 `render()` 发出带 `[image]` 占位符与 base64 附件的文本摘要用于消息文本记录（transcript），并保留 width/height 元数据为下游具备视觉能力的消费方。

### 安全与策略

捕获屏幕与注入输入是宿主能代表 agent 执行的两个最高信任操作。DSH 既有信任边界是执行会话的用户；计算机使用把它放宽到任意屏幕内容与输入事件。

| 风险 | 缓解 |
|---|---|
| 截屏泄露凭据、私有窗口、MFA 提示 | 将捕获字节视为仅绑定附件；不持久化进会话日志。要求显式使用。 |
| 输入注入覆盖用户意图 | 工具调用已由 `dsh-interaction` 审批门禁；desktop seam 不绕过审批。 |
| `ydotool` 需要 root/uinput 组 | `ydotoold` 不可达时大声失败。不暴露任何向 `sudo` 或 setuid 的回退。 |
| Wayland seat 劫持（virtual-keyboard 到其他窗口） | `wtype` 面向活动 seat；agent 必须已持有用户注意力。明确记录此限制。 |
| 沙箱化执行（flatpak/wrap） | 沙箱内的桌面能力受 portal 限制；本地 provider 经 `ctx.subprocess` 非沙箱运行，与拥有宽权限或已配置 ssh 的 `tool-bash` 相同。 |

桌面工具自身不应声明 `sandbox_permissions`；当宿主执行环境拒绝屏幕/输入访问时应失败关闭，避免提示用户放宽沙箱以授予截屏能力。`desktop-local` provider 可在挂载时探测 env，暴露一个 `DesktopCapabilities` 值；当没有可用 backend 时，`tool-desktop` 将其渲染为提示词段落提示。

### 构建与依赖约束

`native/` 下无新原生 addon；复用 `ctx.subprocess`（已拥有 node-pty/spawn）。可选的 OS 级依赖（`grim`、`wtype`、`ydotool` 及 `ydotoold` daemon）声明为可选依赖或在运行时校验；缺失者降级 provider 选择，而非破坏包。除非有具体客户信号，否则避免 X11 回退；添加 X11 专属路径会扩大测试矩阵，并给人以虚假的可移植性错觉。在这些二进制不存在的 macOS/Windows runner 上，类型检查与单元测试必须继续通过；测试中使用能力探测 mock，CI 不要求这些二进制。

## 曾考虑的替代方案

- **经 xdg-desktop-portal ScreenCast 捕获屏幕。** 否决，因为 portal 可能提示确认，且 D-Bus 会话所有权使其在无头自动化中不顺畅；`grim` 经合成器协议直接捕获，更适合自动化工具使用。
- **仅用 `wtype` 做输入。** 否决，因为它仅键盘、无指针，且 Wayland 事件模型没有全局指针 warp；没有 `ydotool` 的鼠标自动化需要合成器特定扩展，会让 seam 碎片化。
- **现在就加 X11 回退。** 否决，除非有具体客户信号；X11 专属路径会扩大测试矩阵，并给人以虚假的可移植性错觉。
- **把桌面能力打包进 `dsh-web-app`。** 否决，因为 `web-app` 不应假设有显示可用；新增 `dsh-desktop` 组合包让它在有显示的宿主上可选挂载。

## 验收标准

- 一个新 `desktop` 能力族（`packages/desktop/`）以 `web/` 与 `lsp/` 为模板落地，含 Service Definition、本地 provider 与面向模型的工具，且无需改动 `agent-loop`、`session` 或 `core` 包。
- provider 层按会话选择最佳可用截屏与输入 backend，并在所请求动作的 backend 不可用时大声失败。
- 截屏能力经 `grim` 工作；键盘输入经 `wtype` 或 `ydotool` 工作；指针输入要么落地合成器特定 backend，要么作为推迟项明确记录。
- 在这些二进制不存在的 macOS/Windows runner 上，类型检查与单元测试继续通过，使用能力探测 mock 而非要求真实二进制。
- 捕获字节视为仅绑定附件，不持久化进会话日志；输入注入不绕过 `dsh-interaction` 审批门禁。

## 风险

- 确定性的鼠标+键盘自动化在任意 Wayland 合成器上目前没有通用方案；指针输入可能作为推迟项保留，seam 因此对 GNOME/Mutter 等滞后暴露 `virtual-keyboard` 的合成器不完整。
- `ydotool` 需要 root 级权限与长驻 daemon，放宽了既有信任边界；不暴露任何向 `sudo` 或 setuid 的回退，且 `ydotoold` 不可达时大声失败。
- Wayland 安全不变量跨合成器各异；GNOME 的「Remote Desktop」portal 与 Sway 的无反馈输入模型需要单独的测试宿主，扩大了 CI 验证面。
- 多显示器选择尚未建模，初始实现只面向主输出；模型原生视觉负责屏幕文本提取，OCR 不在该能力 seam 范围内。
