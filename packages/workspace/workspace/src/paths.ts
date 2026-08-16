/**
 * Path canonicalization for workspace identity.
 * @module @deepseek-ai/dsh-workspace/src/paths
 */

import { realpath } from 'node:fs/promises'

/**
 * Identify a workspace URI whose directory is owned by a remote provider.
 * @param path - Workspace identity to classify.
 * @returns `true` for SSH workspace URIs.
 */
export function isRemoteWorkspacePath(path: string): boolean {
  return /^ssh:\/\//i.test(path)
}

/**
 * Canonicalize a local directory path via `fs.realpath`, or normalize an SSH
 * workspace URI without probing the local filesystem. Trailing slashes, `..`
 * segments, and symlinks are resolved for local paths; URI identity is the
 * normalized URL string. This is the ONE uniqueness canon of the package —
 * workspace paths are stored canonicalized and attach-time session `cwd` checks
 * use the same canon. A missing local path rejects with the original `ENOENT`;
 * an SSH URI is validated by its provider when it is used.
 * @param path - The path to canonicalize.
 * @returns the canonical absolute path.
 */
export async function realpathNormalize(path: string): Promise<string> {
  if (isRemoteWorkspacePath(path)) return new URL(path).toString()
  return await realpath(path)
}
