# @deepseek-ai/dsh-ssh

[English](README.md) | 中文

面向 DeepSeek Harness 的 OpenSSH 传输和远程执行提供方。本包不使用原生 SSH 绑定：认证、主机密钥校验、代理转发和密钥交换均交给平台的 `ssh` 可执行文件及用户的 OpenSSH 配置。

## 组合方式

将一个 `SshConnection` 行挂载为 `ctx.ssh`，再用 `SshFileSystem` 和 `SshBashExecutor` 替换本地提供方。文件系统提供方在远程主机解析 POSIX 路径；Shell 提供方在配置的远程工作目录运行命令。保留普通的本地 `SubprocessRuntime`，因为它负责本地 OpenSSH 客户端进程及其输出生命周期。

连接行要求填写 `host`，并接受 `port`、`identityFile`、`knownHosts`、`connectTimeoutSeconds`、`strictHostKeyChecking` 和 `remoteShell`。主机密钥校验默认为 `yes`；部署只有在明确选择后才能使用更宽松的策略。`BatchMode=yes` 会禁用密码提示，因此认证不可用时会失败而不会阻塞 Agent 回合。

文件系统行接受绝对 POSIX 路径或 `ssh://host/path` 工作区 URI 形式的 `cwd`，以及用于整文件文本读取的正数字节上限 `maxReadBytes`。需要工作区注册表保留远程工作区身份时，将该 URI 作为 Session 的 `cwd`。文件身份、版本、目录列表、读取、原子写入和字面编辑均通过远程命令完成；提供方返回 `ssh://` 文件 URL，而不是本地 `file://` URL。

## Model Experience

### 远程文件和命令

#### What the model sees

模型看到的文件系统和 Shell 工具契约与本地部署相同。工具结果包含远程 POSIX 执行世界中的路径；传输方式和 SSH 连接字段不会加入提示词或工具 schema。

#### Token effect

远程传输不会增加提示词 section 或工具字段。Token 用量遵循现有文件系统和 Shell 工具结果。

#### KV Cache effect

连接配置不会注入模型请求。远程命令输出可能改变通常的工具结果内容，因此会产生正常的请求缓存前缀变化。

## 安全性和限制

- OpenSSH 在本地运行，因此部署主机必须提供 `ssh` 可执行文件，并且凭据必须能在无交互密码提示的情况下使用。
- 远程提供方要求 POSIX Shell 以及 `readlink`、GNU 风格 `stat`、`base64`、`mktemp` 和标准文件工具。Windows OpenSSH 目标需要单独的提供方。
- 远程文件读取遵守文件系统消费者请求的上限；连接辅助器会拒绝超出上限的捕获输出，而不会静默截断。
- 远程版本检查和编辑使用多次 SSH 往返。观察和发布之间仍可能有并发写入；调用方必须处理 `FS_STALE_VERSION`，并从新读取开始重试。
- 本包不提供远程 PTY 或远程终端提供方。只有在执行世界确实有意保持本地时，才组合现有终端能力。
