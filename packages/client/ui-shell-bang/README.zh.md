# @deepseek-ai/dsh-client-ui-shell-bang

[English](README.md) | 中文

面向 Web composer 的 shell 模式界面，对应 [`@deepseek-ai/dsh-shell-bang`](../../interaction/shell-bang/README.md)。

浏览器端注册两项贡献：

- 无渲染的 `conversation.input.overlay` 标记：草稿以 `!` 开头时发布 `data-shell-mode`。内置样式为 composer 卡片绘制错误边框与色调，并减少文本层左内边距，使开头的 `!` 位于卡片边缘。
- `!` 输入触发源：候选来自主机端点 `/api/shell-bang/complete`。浏览器发送活动 session id，主机从该 session 解析 cwd，并使用配置的默认 shell 执行对象，因此补全遵循其语法。激活时会通过 `ctx.settingsScope` 绑定 `shell` settings 命名空间，因此 settings revision 变化会使补全缓存失效。浏览器按 session／工作区／settings revision 键保留成功响应并限制缓存大小；query 只追加非空格字符时在本地细化；候选携带完整插入提示，因此按 token 返回的 shell 结果仍会保留已输入的命令前缀。Enter 仍提交整行，主机插件使用同一个配置的默认 shell 执行它。

输入触发管线把开头的 `!` 视为整行触发器，包括首个 token 后的空格，因此 fish 可以补全 `git checkout ` 及文件参数。

## Model Experience

### Composer shell-mode input

#### What the model sees

没有额外内容。浏览器端不会修改提交文本；唯一面向模型的行为由主机插件负责。

#### Token effect

不直接增加 token；提交的 `!` 行由主机插件消费或改写。

#### KV Cache effect

没有直接影响；主机插件决定成功或失败改写，从而决定 model request 是否变化。

## Known Limitations and Deferred Work

- **补全通过点击或 Enter 菜单驱动，不是行内 ghost text**：候选使用标准触发菜单；没有添加自定义行内补全引擎。
- **补全取决于选定的提供方**：fish 提供最完整的原生语法补全；bash 与 zsh 提供命令名补全，dash、ash 和显式配置为 `posix` 语法的自定义路径从 PATH 枚举可执行文件。
