# @deepseek-ai/dsh-ssh

English | [中文](README.zh.md)

OpenSSH transport and remote execution providers for DeepSeek Harness. The package avoids native SSH bindings: authentication, host-key verification, agent forwarding, and key exchange are delegated to the platform's `ssh` executable and the user's OpenSSH configuration.

## Composition

Mount one `SshConnection` row as `ctx.ssh`, then replace the local provider rows with `SshFileSystem` and `SshBashExecutor`. The filesystem provider resolves POSIX paths on the remote host; the shell provider runs commands in the configured remote working directory. Keep the ordinary local `SubprocessRuntime` mounted because it owns the local OpenSSH client process and its output lifecycle.

The connection row requires `host`. It accepts `port`, `identityFile`, `knownHosts`, `connectTimeoutSeconds`, `strictHostKeyChecking`, and `remoteShell`. Host-key checking defaults to `yes`; a deployment must choose a less strict policy explicitly. Password prompts are disabled by `BatchMode=yes` and therefore fail instead of blocking an agent turn.

The filesystem row accepts `cwd`, an absolute POSIX path or an `ssh://host/path` workspace URI, and `maxReadBytes`, the positive byte cap used by whole-file text reads. Use the URI as the session's `cwd` when the workspace registry must retain the remote workspace identity. File identities, versions, listings, reads, atomic writes, and literal edits are carried by remote commands; the provider returns `ssh://` file URLs rather than local `file://` URLs.

## Model Experience

### Remote files and commands

#### What the model sees

The model sees the same `SshFileSystem` and shell tool contracts as a local deployment. Tool results contain paths from the remote POSIX execution world; the transport and SSH connection fields are not added to prompts or tool schemas.

#### Token effect

Remote transport does not add prompt sections or tool fields. Token use follows the existing filesystem and shell tool results.

#### KV Cache effect

Connection configuration is not injected into model requests. Remote command output can change normal tool-result content and therefore the usual request cache prefix.

## Known Limitations and Deferred Work

- OpenSSH runs locally, so the deployment host must provide an `ssh` executable and credentials that work without an interactive password prompt.
- Remote providers require a POSIX shell with `readlink`, GNU-style `stat`, `base64`, `mktemp`, and standard file utilities. Windows OpenSSH targets need a separate provider.
- Remote filesystem reads are bounded by the filesystem consumer's requested limit; the connection helper rejects oversized captured output rather than truncating it.
- Remote version checks and edits use multiple SSH round trips. A concurrent writer can still change a file between the observation and publication; callers must handle `FS_STALE_VERSION` and retry from a fresh read.
- The package does not provide a remote PTY or remote terminal provider. Compose the existing terminal capability only when its execution world is intentionally local.
