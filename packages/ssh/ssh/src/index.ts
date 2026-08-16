/**
 * SSH transport and remote execution providers for DeepSeek Harness.
 * @module @deepseek-ai/dsh-ssh
 */

import type {} from '@deepseek-ai/dsh-bash-local'
import type {} from '@deepseek-ai/dsh-fs'
import type {} from '@deepseek-ai/dsh-subprocess'
import { SshConnection } from './connection.ts'

export { SshConnection, buildSshArgv, quotePosix, remoteWorkspacePath } from './connection.ts'
export type { Config as SshConfig, ResolvedConfig as ResolvedSshConfig, SshExecOptions, SshExecResult, SshProcess } from './connection.ts'
export { SshFileSystem } from './filesystem.ts'
export { SshBashExecutor } from './bash.ts'

export default SshConnection
