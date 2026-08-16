# @deepseek-ai/dsh-shell-bang

[English](README.md) | 中文

面向聊天界面的用户 `!` shell 命令。内容恰好为 `!<command>` 的 prompt 会在接收 session 的工作区中通过 `ctx.shell` 执行。持久化的 `command/run`／`command/done` 生命周期事件会记录解析后的 shell profile 并渲染为普通命令行；命令成功时消费该 prompt，不开启 model turn；命令失败时将其替换为面向模型的诊断消息，使模型看到输出并继续处理。

同一个 runner 也注册为 `/shell` slash command。两个入口都会在 `command/run` 中记录解析后的 shell profile；该入口的失败同样会为模型排队诊断消息。

组装可选的 `webServer` 服务时，插件注册 `GET /api/shell-bang/complete?sessionId=<session-id>&query=<line>&shell=<execution-id>`。Host 从活动 session 的不可变 header 解析 cwd，并忽略客户端提供的 cwd；未知 session 或没有 cwd 的 session 会安全失败。它委托给 `ctx.shell.complete`，因此配置的默认执行对象及其语法决定补全行为；响应为 `{ candidates: [{ name, description? }] }`，路由还限制条目数、字段长度和总字节数。可执行文件缺失、补全不可用或请求被取消时返回空候选列表。

## Model Experience

### Failed `!` command

#### What the model sees

失败命令渲染出的 stdout/stderr 与退出状态，并包裹在下面稳定的 system-reminder 字面量中。

##### Verbatim text for this field, when needed

```markdown
<system-reminder>
The shell command submitted with the `!` shortcut failed. Use the output below to diagnose the problem, fix it, and continue with the user’s request.

Command: <command>

Output:
<rendered shell result>
</system-reminder>
```

#### Token effect

成功时不增加 token；失败时，诊断消息与渲染后的输出进入原 prompt 原本占用的 step。

#### KV Cache effect

成功只追加 log-only command 事件，不改变 model-request 前缀。失败会替换用户 prompt，从被替换的 prompt 开始的复用失效；更早的 request 前缀仍可复用。

## Known Limitations and Deferred Work

- **只拦截单条消息**：与其他用户输入共享 step 的 `!` prompt 会被独立处理，成功命令会被移除，但命令行始终命名为 `shell`。
- **补全仅支持 Web 且由点击驱动**：浏览器源将选定 shell 的有界输出送入现有触发菜单；有意不支持非开头位置的行内 `!` 文本补全。
