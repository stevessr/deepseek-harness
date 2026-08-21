# Agent Note：Web 终端控件

Status: implemented

English | [English](2026-08-16-web-terminal-controls.md)

## Problem

Web GUI 终端插件之前提供侧边栏底部按钮，但终端界面属于页面级 overlay；终端设置还使用了与设置页面其余部分不一致的浏览器原生 select 控件。

## Decision

`@deepseek-ai/dsh-client-ui-terminal` 只注册 root `shell.overlay` contribution。移除侧边栏底部操作、对应的 trigger 组件及 sidebar 依赖；PTY 所有权、overlay 渲染和面向 session 的程序化传输保持不变。

终端设置中的默认 shell 与每个自定义 shell 路径的补全语法都使用共享的页面菜单 primitive。触发器使用页面 token 颜色、胶囊圆角、焦点环、禁用态、选中项和 portal 菜单行为，不再使用浏览器原生 select。

## 考虑过的替代方案

- 保留侧边栏底部操作：这样会通过仅用于导航的控件暴露页面级 overlay，并要求侧边栏拥有终端 UI 状态。
- 保留原生 select：这样会保留浏览器默认行为，但终端设置在视觉和行为上会继续不同于共享设置菜单。

## Consequences

终端 overlay 不再由页面提供打开按钮，因此由宿主决定如何暴露或挂载 overlay。Shell 设置保留可键盘访问的菜单选择，并保持执行对象与自定义路径现有的 JSON 编辑和重置流程。终端控件之外的通用设置选择器保持不变。

## Testing

定向 `ui-terminal` 与 `ui-settings-plugins` 测试覆盖仅 overlay 的 slot 注册、trigger 移除、菜单选择、禁用态和自定义语法编辑。两个 client 包的 TypeScript 检查与 bundle 均通过。

## Related

- [Web interactive shell bridge](2026-08-15-web-interactive-shell-bridge.md)——PTY 传输和 overlay 生命周期。
- [Shell execution objects and completion](2026-08-16-shell-execution-objects-and-completion.md)——宿主侧 shell 选择与补全设置。
