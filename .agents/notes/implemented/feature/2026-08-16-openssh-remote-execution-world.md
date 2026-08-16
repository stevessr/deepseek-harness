# Agent Note: OpenSSH-backed remote execution world

Status: implemented

English | [中文](2026-08-16-openssh-remote-execution-world.zh.md)

## Problem

DeepSeek Harness providers need one execution world for filesystem paths and shell commands. A remote workspace must not require a native Node SSH binding, because native bindings add platform-specific installation and build requirements to every deployment. The existing filesystem and shell seams also require stable target identities, typed errors, bounded reads, guarded writes, cancellation, and managed process teardown.

## Decision

The SSH package uses the platform OpenSSH client as its only transport. SshConnection owns destination and host-key options, disables password prompts with BatchMode=yes, and exposes command execution with byte limits and abort handling. Authentication remains the responsibility of the local OpenSSH configuration, agent, or identity file.

SshFileSystem translates remote POSIX metadata, reads, directory listings, atomic temporary-file publication, and literal edits into the existing ctx.fs contract. It returns branded target and version values and does not expose SSH connection fields to filesystem consumers. SshBashExecutor reuses the standard shell lifecycle and local ctx.subprocess only to manage the OpenSSH client process; command working directories and explicit environment entries are applied on the remote host.

The provider rows are composable rather than hidden behind a second tool protocol: mount SshConnection, replace the filesystem and shell provider rows, and keep the local subprocess provider for the client process. A session whose cwd is an absolute remote POSIX path or an ssh:// workspace URI then uses the remote execution world for filesystem tools and shell execution. The workspace registry keeps an ssh:// URI without probing the local filesystem.

This implementation addresses the concern recorded in [the portable execution-world note](../architecture/2026-07-28-portable-execution-world-consumers.md) by preserving the structured filesystem seam at the provider boundary. Shell commands are transport mechanics; the provider still returns FsTarget, FsInfo, FsDirEntry, FsWriteOutcome, FsEditOutcome, and typed FsError values rather than exposing unstructured command output to consumers.

## Alternatives considered

A native SSH binding was rejected because it introduces compiled dependencies and platform-specific installation failures. An SSHFS-only mount was rejected because it would make the existing filesystem and shell providers depend on a local mount and would not expose remote process lifecycle through the harness seams. A plain shell-command facade was rejected because consumers would lose structured target identities, typed filesystem errors, and guarded mutation results.

## Consequences

Deployments need OpenSSH and a non-interactive authentication path on the local host. Remote filesystem operations add SSH round trips and target POSIX utility requirements, while existing filesystem and shell consumers keep their contracts and model-visible schemas. The local subprocess provider remains part of the remote composition because the OpenSSH client is the managed process.

## Security and failure behavior

Host-key verification defaults to strict checking and can be relaxed only through explicit configuration. OpenSSH is always run with BatchMode=yes, so unavailable credentials fail the operation instead of waiting for a password. Remote command output is rejected when it exceeds the requested capture budget. Remote file edits re-check the observed version before publication and report FS_STALE_VERSION when the version has changed.

The remote providers target POSIX hosts with GNU-style stat, readlink, base64, mktemp, and standard file utilities. They do not provide a remote PTY; terminal support remains a separate capability decision.

## Verification

Unit coverage pins POSIX argument quoting and explicit OpenSSH options. The SSH package typechecks as a project, and the lockfile has no compiled SSH dependency or native-build allowlist entry.
