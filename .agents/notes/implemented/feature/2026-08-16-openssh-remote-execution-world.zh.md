# Agent Note：基于 OpenSSH 的远程执行世界

Status: implemented

[English](2026-08-16-openssh-remote-execution-world.md) | 中文

## Problem

DeepSeek Harness 提供方需要让文件系统路径和 Shell 命令属于同一个执行世界。远程工作区不应要求原生 Node SSH 绑定，因为原生绑定会把平台相关的安装和编译要求带到每个部署中。现有文件系统和 Shell seam 还要求稳定的目标身份、类型化错误、受限读取、受保护写入、取消以及受管理的进程拆卸。

## Decision

SSH 包只使用平台的 OpenSSH 客户端作为传输。SshConnection 负责目标地址和主机密钥选项，使用 BatchMode=yes 禁用密码提示，并提供带字节上限和 abort 处理的命令执行。认证仍由本地 OpenSSH 配置、代理或 identity 文件负责。

SshFileSystem 把远程 POSIX 元数据、读取、目录列表、临时文件原子发布和字面编辑转换为现有的 ctx.fs 契约。它返回带 brand 的目标和版本值，不把 SSH 连接字段暴露给文件系统消费者。SshBashExecutor 复用标准 Shell 生命周期，只使用本地 ctx.subprocess 管理 OpenSSH 客户端进程；命令工作目录和显式环境变量在远程主机上生效。

提供方行可以组合，而不需要隐藏的第二套工具协议：挂载 SshConnection，替换文件系统和 Shell 提供方行，并保留本地 subprocess 提供方管理客户端进程。当 Session 的 cwd 是绝对远程 POSIX 路径或 ssh:// 工作区 URI 时，文件系统工具和 Shell 执行就会使用远程执行世界。工作区注册表会保留 ssh:// URI，而不会探测本地文件系统。

这项实现通过在提供方边界保留结构化文件系统 seam，回应了[可移植执行世界说明](../architecture/2026-07-28-portable-execution-world-consumers.md)中的约束。Shell 命令只是传输机制；提供方仍返回 FsTarget、FsInfo、FsDirEntry、FsWriteOutcome、FsEditOutcome 和类型化 FsError，而不是把无结构的命令输出暴露给消费者。

## Alternatives considered

由于原生 SSH 绑定会引入编译依赖和平台相关的安装失败，因此不采用。只使用 SSHFS 挂载也不采用，因为这样会让现有文件系统和 Shell 提供方依赖本地挂载，并且无法通过 Harness seam 暴露远程进程生命周期。只提供普通 Shell 命令 facade 也不采用，因为消费者会失去结构化目标身份、类型化文件系统错误和受保护变更结果。

## Consequences

部署主机需要 OpenSSH 以及非交互式认证路径。远程文件系统操作会增加 SSH 往返并要求 POSIX 工具，而现有文件系统和 Shell 消费者仍保持原有契约和面向模型的 schema。由于 OpenSSH 客户端是受管理的进程，本地 subprocess 提供方仍是远程组合的一部分。

## Security and failure behavior

主机密钥校验默认严格开启，只有显式配置才能放宽。OpenSSH 始终使用 BatchMode=yes，因此凭据不可用时会失败，而不会等待密码。远程命令输出超过请求的捕获上限时会被拒绝。远程文件编辑会在发布前重新检查已观察版本，版本变化时报告 FS_STALE_VERSION。

远程提供方面向具备 GNU 风格 stat、readlink、base64、mktemp 和标准文件工具的 POSIX 主机。不提供远程 PTY；终端支持仍是独立的能力选择。

## Verification

单元测试固定 POSIX 参数引用和显式 OpenSSH 选项。SSH 包作为项目通过类型检查，lockfile 中不再有需要编译的 SSH 依赖或原生构建 allowlist 条目。
