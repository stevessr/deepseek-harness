# Agent Note: Shell 执行对象与补全

Status: implemented

[English](2026-08-16-shell-execution-objects-and-completion.md) | 中文

## Problem

shell-bang 补全路由直接调用 fish，结果数量固定且较小，每次查询细化都会重新请求主机。命令执行本身始终调用 bash，因此补全语法和执行语法无法跟随选定的 shell 或自定义可执行文件。

## Decision

`dsh-shell` 服务提供可选的执行对象与有界补全，不要求每个提供方都实现它们。`ShellExecution` 携带 id、可执行路径和 `ShellSyntax`；`ShellExecRequest.executionId` 供受信任的进程内调用方选择对象，已解析的 spec 将该对象传入本地提供方和沙箱 argv 构造。面向模型的 bash 工具不公开此选择器，仍使用配置的默认值。`LocalBashExecutor` 会拒绝缺少已解析执行对象的 spec，而不会静默选择 bash；调用方必须将 `resolve()` 的结果传给 `run()` 或 `start()`。

`LocalBashExecutor` 默认提供 `bash`、`dash`、`zsh`、`fish` 和 `ash` 对象。`shellPaths` 是 `{ path, syntax }` 记录数组，每个自定义可执行文件都显式声明补全语法，不依赖 basename 猜测。`defaultShell` 选择普通命令所用对象，补全受 `completionLimit` 与 `completionTimeoutMs` 限制。沙箱提供方把选定的可执行文件与命令作为同一个 argv 进行限制，而不是重新构造 bash 命令。

本地补全提供方按语法分派：fish 使用 `complete -C`，bash 与 zsh 返回命令名候选，dash、ash 以及配置为 `posix` 的自定义路径从 PATH 枚举可执行文件。PATH 回退枚举具有目录数、条目数和补全 deadline 上限。shell-bang 路由委托 `ctx.shell.complete`，接受可选 execution id，从活动 session id 获取 cwd；没有可用 cwd 时安全失败。

shell-bang 的两个入口都会在 `command/run` 中以 `shellProfile` 记录解析后的执行对象；渲染结果的标题包含 profile id，回放的命令行也显示该日志中的 id。浏览器与回放路径不会从当前设置推断历史 shell 选择。

浏览器源按 session／工作区／settings revision 缓存键保留成功响应，在固定上限内维护最近最少使用的条目。当新 query 只追加非空格字符时，它复用已有响应，在本地过滤并排序按 token 返回的候选，同时刷新完整插入提示；选择候选时会保留已经输入的命令前缀。设置卡片通过与页面共用风格的菜单选择器开放默认 shell，并为每个自定义路径提供语法选择，因此补全和 `!` 执行使用同一个选择。

## Alternatives considered

**只保留 fish 补全。** 拒绝，因为 shell 选择会影响命令执行却不会影响菜单，没有 fish 的部署也无法获得有用补全。提供方现在为每种支持的语法选择明确策略；可执行文件不可用时安全地返回空列表。

**只把 shell 选择保存在浏览器状态中。** 拒绝，因为浏览器状态不能改变提交的 `!` 行在主机上运行的命令。默认值保存在 shell settings 命名空间中，补全与执行路径都读取它。

**把选定 shell 编码进命令文本。** 拒绝，因为这会改变用户可见命令、增加 quoting 复杂度，并把 UI 选择语法泄露到命令历史与模型诊断。执行对象选择保留在提供方配置或受信任请求字段中。

**用 bash 包装选定命令。** 拒绝，因为外层 bash 会拥有解析权，沙箱 argv 也不再表示选定的可执行文件。本地与沙箱提供方直接构造 `<path> -c <command>`。

**回放时从当前设置推断历史 shell。** 拒绝，因为命令记录后设置可能改变。选定的执行对象作为持久 command metadata 保存，渲染结果与命令行使用记录中的 id。

## Consequences

POSIX 本地提供方支持五个内置选择和接受 `-c` 的自定义可执行文件；自定义语法在配置中显式声明。fish 提供最完整的按语法补全；bash 与 zsh 补全命令名，dash、ash 和 `posix` 自定义路径使用有界 PATH 发现。可编程适配器使用受管的 shell 执行路径，因此沙箱提供方会限制选定的可执行文件；适配器有查询、超时和 stdout 上限，而 PATH 发现不会加载 shell 专用补全函数。Web 路由还限制候选条目、字段和序列化字节数，并在请求断开时取消提供方工作。客户端细化减少主机流量，缓存键包含 session 工作区身份且缓存有固定上限。

PowerShell 收到 POSIX execution id 时会拒绝，而不是静默执行 PowerShell。没有覆盖可选执行或补全方法的其他提供方保留原有调用行为，并返回无可选列表或补全行。settings 命名空间由提供方家族共享；POSIX 提供方声明选择器控件可用，PowerShell 提供方将其标记为不可用，卡片会隐藏这些控件。

## Testing

提供方聚焦测试覆盖内置列表、显式自定义语法、默认解析、命令名与有界 PATH 补全、非法选择、补全上限和辅助解析。沙箱测试断言可编程补全适配器以选定 shell 的精确 argv 进入限制。PowerShell 测试断言 POSIX execution id 会安全拒绝。shell-bang 测试覆盖 session cwd 绑定、请求取消、响应上限、有界路由输入、清理、profile 记录和带 profile 的输出；conversation 测试覆盖回放时的 profile 渲染；无 key 的已组装 composition 浏览器测试覆盖执行、持久化、重新加载和稳定 UI golden。客户端测试覆盖非空格缓存复用、工作区键失效、LRU 淘汰、空格导致的失效、排序和完整插入提示。设置卡片测试覆盖结构化自定义路径／语法暂存、页面风格菜单选择器及已有保存／重置行为。lint 与 type-equivalence 检查覆盖服务及生成的 subsystem API。

## Related

- [Web 交互式 shell 桥接](2026-08-15-web-interactive-shell-bridge.md)：用户终端输入和 PTY 所有权与一次性 shell-bang 执行保持分离。
- [PowerShell executor and tool](2026-08-01-pwsh-tool-and-executor.md)：Windows 提供方仍是独立的 shell 家族，不继承 POSIX 选择器。
- [Shell subsystem reference](../../../../docs/subsystems/shell.md)：当前服务词汇与生成的 Cordis API。
