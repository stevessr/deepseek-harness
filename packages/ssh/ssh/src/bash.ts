/**
 * Bash executor that sends every command to the configured SSH host.
 * @module @deepseek-ai/dsh-ssh/bash
 */

import { LocalBashExecutor } from '@deepseek-ai/dsh-bash-local'
import type { Config as LocalBashConfig } from '@deepseek-ai/dsh-bash-local'
import { quotePosix, remoteWorkspacePath } from './connection.ts'
import type { ShellExecSpec } from '@deepseek-ai/dsh-shell'

/** Configuration accepted by the inherited bash executor. SSH fields belong to the ssh service row. */
export type Config = LocalBashConfig

/** Remote bash executor. It reuses the standard shell lifecycle and local OpenSSH process management. */
export class SshBashExecutor extends LocalBashExecutor {
  static override inject = ['subprocess', 'ssh']


  /** Build an SSH argv that changes directory and starts the selected remote shell. */
  protected override executionArgv(spec: ShellExecSpec): readonly string[] {
    const executionPath = spec.execution?.path ?? this.ctx.ssh.config.remoteShell
    const environment = { ...spec.env, ...spec.dshEnv }
    const assignments = Object.entries(environment)
      .filter((entry): entry is [string, string] => entry[1] !== undefined)
      .map(([key, value]) => key + '=' + quotePosix(value))
      .join(' ')
    const remote = 'cd -- ' + quotePosix(remoteWorkspacePath(spec.workdir, this.ctx.ssh.config)) + ' && '
      + (assignments.length > 0 ? assignments + ' ' : '')
      + quotePosix(executionPath) + ' -c ' + quotePosix(spec.command)
    return [this.ctx.ssh.config.binary, ...this.ctx.ssh.argv([this.ctx.ssh.config.remoteShell, '-lc', remote])]
  }
}

export default SshBashExecutor
