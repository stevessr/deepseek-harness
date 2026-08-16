/**
 * Remote filesystem provider over OpenSSH.
 * @module @deepseek-ai/dsh-ssh/filesystem
 */

import { posix } from 'node:path'
import { Buffer } from 'node:buffer'
import z from '@deepseek-ai/schemastery'
import { FileSystem, FsError, FsTargetKey, FsVersion } from '@deepseek-ai/dsh-fs'
import type { FsDirEntry, FsEditOutcome, FsEditRequest, FsInfo, FsPathInfo, FsTarget, FsWriteIntent, FsWriteOutcome } from '@deepseek-ai/dsh-fs'
import { Context } from '@deepseek-ai/cordis'
import { quotePosix, remoteWorkspacePath } from './connection.ts'

const BINARY_SAMPLE_BYTES = 8192

type RemoteStat = { version: ReturnType<typeof FsVersion>; type: FsInfo['type']; size: number }

function normalize(value: string): string { return value.replaceAll('\r\n', '\n') }
function asError(error: unknown, operation: string, path: string): FsError {
  if (error instanceof FsError) return error
  const text = String(error)
  const code = /permission denied|operation not permitted/i.test(text) ? 'FS_PERMISSION_DENIED' : 'FS_IO_ERROR'
  return new FsError('cannot ' + operation + ' "' + path + '": ' + text, code, { cause: error })
}
function decodeText(bytes: Uint8Array, path: string): string {
  if (bytes.subarray(0, BINARY_SAMPLE_BYTES).includes(0)) throw new FsError('cannot read "' + path + '": binary file', 'FS_NOT_TEXT')
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
  catch (error) { throw new FsError('cannot read "' + path + '": invalid UTF-8 text', 'FS_NOT_TEXT', { cause: error }) }
}
function statType(value: string): FsInfo['type'] {
  if (value === 'regular file') return 'file'
  if (value === 'directory') return 'directory'
  return 'other'
}
function parseStat(text: string, path: string): RemoteStat {
  const [kind, size, mtime, inode] = text.trim().split('\t')
  if (kind === undefined || size === undefined || mtime === undefined || inode === undefined) throw new Error('invalid stat response')
  const numericSize = Number(size)
  if (!Number.isSafeInteger(numericSize) || numericSize < 0) throw new Error('invalid remote file size')
  return { type: statType(kind), size: numericSize, version: FsVersion(`ssh:${inode}:${mtime}:${numericSize}:${path}`) }
}

/** Remote filesystem backed by the system OpenSSH client. */
export class SshFileSystem extends FileSystem {
  static inject = ['ssh']
  static Config: z<{ cwd?: string; maxReadBytes?: number }> = z.object({
    cwd: z.string().default('/'),
    maxReadBytes: z.number().default(64 * 1024 * 1024),
  })

  /** The provider has no local sandbox; remote policy is composed separately. */
  override get sandboxMode(): undefined { return undefined }

  /** Remote base directory used for relative paths. */
  readonly cwd: string
  /** Maximum complete file size accepted by readText. */
  readonly maxReadBytes: number

  constructor(ctx: Context, config: { cwd?: string; maxReadBytes?: number } = {}) {
    super(ctx)
    this.cwd = remoteWorkspacePath(config.cwd ?? '/', this.ctx.ssh.config)
    this.maxReadBytes = config.maxReadBytes ?? 64 * 1024 * 1024
    if (!posix.isAbsolute(this.cwd)) throw new Error('ssh filesystem: cwd must be an absolute POSIX path')
    if (!Number.isSafeInteger(this.maxReadBytes) || this.maxReadBytes <= 0) throw new Error('ssh filesystem: maxReadBytes must be a positive safe integer')
  }

  override async resolve(path: string, opts?: { cwd?: string; signal?: AbortSignal }): Promise<FsTarget> {
    if (path.trim().length === 0) throw new FsError('file_path must be a non-empty string', 'FS_NOT_FOUND')
    const base = remoteWorkspacePath(opts?.cwd ?? this.cwd, this.ctx.ssh.config)
    const displayPath = posix.resolve(base, path)
    try {
      const result = await this.ctx.ssh.exec('readlink -f -- ' + quotePosix(displayPath) + ' 2>/dev/null || printf %s ' + quotePosix(displayPath), { signal: opts?.signal, maxOutputBytes: 16 * 1024 })
      if (result.exitCode !== 0) throw new Error(result.stderr.toString('utf8'))
      const canonical = result.stdout.toString('utf8').trim()
      if (!posix.isAbsolute(canonical)) throw new Error('remote resolve returned a non-absolute path')
      return { targetKey: FsTargetKey(canonical), displayPath }
    } catch (error) { throw asError(error, 'resolve', displayPath) }
  }

  override processPath(target: FsTarget): string { return String(target.targetKey) }
  override fileUrl(target: FsTarget): string { return 'ssh://' + this.ctx.ssh.config.host + target.displayPath }
  override contains(parent: FsTarget, child: FsTarget): boolean {
    const relative = posix.relative(this.processPath(parent), this.processPath(child))
    return relative === '' || (relative !== '..' && !relative.startsWith('../') && !posix.isAbsolute(relative))
  }

  private async remoteStat(target: FsTarget, signal?: AbortSignal): Promise<RemoteStat | undefined> {
    const command = 'if [ -e ' + quotePosix(this.processPath(target)) + ' ]; then stat -Lc %F\\t%s\\t%Y\\t%i ' + quotePosix(this.processPath(target)) + '; else exit 3; fi'
    const result = await this.ctx.ssh.exec(command, { signal, maxOutputBytes: 2048 })
    if (result.exitCode === 3) return undefined
    if (result.exitCode !== 0) throw asError(result.stderr.toString('utf8'), 'stat', target.displayPath)
    return parseStat(result.stdout.toString('utf8'), target.displayPath)
  }

  override async stat(target: FsTarget, signal?: AbortSignal): Promise<FsInfo | undefined> {
    try { return await this.remoteStat(target, signal) }
    catch (error) { throw asError(error, 'stat', target.displayPath) }
  }

  override async lstat(path: string, opts?: { cwd?: string }, signal?: AbortSignal): Promise<FsPathInfo | undefined> {
    const target = await this.resolve(path, {
      ...(opts?.cwd !== undefined ? { cwd: opts.cwd } : {}),
      ...(signal !== undefined ? { signal } : {}),
    })
    const info = await this.stat(target, signal)
    return info === undefined ? undefined : { ...info, type: info.type }
  }

  override async readBytes(target: FsTarget, signal: AbortSignal | undefined, maxBytes: number): Promise<Uint8Array> {
    if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new Error('ssh filesystem: maxBytes must be positive')
    try {
      const info = await this.remoteStat(target, signal)
      if (info === undefined) throw new FsError('cannot read "' + target.displayPath + '": not found', 'FS_NOT_FOUND')
      if (info.type !== 'file') throw new FsError('cannot read "' + target.displayPath + '": not a regular file', 'FS_NOT_REGULAR_FILE')
      if (info.size > maxBytes) throw new FsError(`cannot read "${target.displayPath}": content exceeds the ${maxBytes}-byte limit`, 'FS_TOO_LARGE')
      const result = await this.ctx.ssh.exec('cat -- ' + quotePosix(this.processPath(target)), { signal, maxOutputBytes: maxBytes })
      if (result.exitCode !== 0) throw new Error(result.stderr.toString('utf8'))
      if (result.stdout.byteLength > maxBytes) throw new FsError(`cannot read "${target.displayPath}": content exceeds the ${maxBytes}-byte limit`, 'FS_TOO_LARGE')
      return result.stdout
    } catch (error) { throw asError(error, 'read', target.displayPath) }
  }

  override async readText(target: FsTarget, signal?: AbortSignal): Promise<string> {
    return decodeText(await this.readBytes(target, signal, this.maxReadBytes), target.displayPath)
  }

  override async streamText(target: FsTarget, signal?: AbortSignal): Promise<AsyncIterable<string>> {
    const text = await this.readText(target, signal)
    return { async *[Symbol.asyncIterator](): AsyncGenerator<string> {
      await Promise.resolve()
      yield text
    } }
  }

  override async listDir(target: FsTarget, signal?: AbortSignal): Promise<FsDirEntry[]> {
    const command = 'for child in ' + quotePosix(this.processPath(target)) + '/*; do [ -e "$child" ] || continue; stat -Lc %F\\t%s\\t%Y\\t%i\\t%n "$child"; done | LC_ALL=C sort'
    try {
      const result = await this.ctx.ssh.exec(command, { signal, maxOutputBytes: 4 * 1024 * 1024 })
      if (result.exitCode !== 0) throw new Error(result.stderr.toString('utf8'))
      return result.stdout.toString('utf8').trimEnd().split('\n').filter(Boolean).map((line) => {
        const [kind, size, mtime, inode, name] = line.split('\t')
        if (!kind || !size || !mtime || !inode || name === undefined) throw new Error('invalid directory listing response')
        const targetPath = posix.join(this.processPath(target), name)
        const parsed = parseStat([kind, size, mtime, inode].join('\t'), targetPath)
        return {
          name,
          type: parsed.type,
          target: { targetKey: FsTargetKey(targetPath), displayPath: targetPath },
          version: parsed.version,
          size: parsed.size,
        }
      })
    } catch (error) { throw asError(error, 'list directory', target.displayPath) }
  }

  override async writeText(target: FsTarget, content: string, expected?: FsWriteIntent, signal?: AbortSignal): Promise<FsWriteOutcome> {
    try {
      const beforeInfo = await this.remoteStat(target, signal)
      if (expected?.kind === 'replaceIfVersion' && (beforeInfo === undefined || beforeInfo.version !== expected.version)) throw new FsError('cannot write "' + target.displayPath + '": file changed since it was read', 'FS_STALE_VERSION')
      if (expected?.kind === 'createIfAbsent' && beforeInfo !== undefined) throw new FsError('cannot overwrite existing "' + target.displayPath + '" without reading it first', 'FS_NOT_OBSERVED')
      if (beforeInfo?.type !== undefined && beforeInfo.type !== 'file') throw new FsError('cannot write "' + target.displayPath + '": not a regular file', 'FS_NOT_REGULAR_FILE')
      const before = beforeInfo === undefined
        ? null
        : normalize(decodeText(await this.readBytes(target, signal, this.maxReadBytes), target.displayPath))
      const encoded = Buffer.from(content, 'utf8').toString('base64')
      const command = 'tmp=$(mktemp ' + quotePosix(posix.join(posix.dirname(this.processPath(target)), '.dsh-write.XXXXXX')) + ') && trap "rm -f -- $tmp" EXIT && base64 -d > "$tmp" && mv -f -- "$tmp" ' + quotePosix(this.processPath(target))
      const result = await this.ctx.ssh.exec(command, { stdin: Buffer.from(encoded), signal, maxOutputBytes: 16 * 1024 })
      if (result.exitCode !== 0) throw new Error(result.stderr.toString('utf8'))
      const after = await this.remoteStat(target, signal)
      if (after === undefined) throw new Error('remote write did not publish a file')
      return { operation: beforeInfo === undefined ? 'create' : 'update', version: after.version, before, after: normalize(content) }
    } catch (error) { throw asError(error, 'write', target.displayPath) }
  }

  override async editText(
    target: FsTarget,
    edit: FsEditRequest,
    expected?: { version: FsVersion },
    signal?: AbortSignal,
  ): Promise<FsEditOutcome> {
    const info = await this.stat(target, signal)
    if (info === undefined || info.type !== 'file') throw new FsError('cannot edit "' + target.displayPath + '": file changed since it was read', 'FS_STALE_VERSION')
    if (expected !== undefined && info.version !== expected.version) throw new FsError('cannot edit "' + target.displayPath + '": file changed since it was read', 'FS_STALE_VERSION')
    const before = normalize(await this.readText(target, signal))
    const oldString = normalize(edit.oldString)
    const newString = normalize(edit.newString)
    if (oldString.length === 0) throw new FsError('cannot edit "' + target.displayPath + '": old_string must be non-empty', 'FS_EDIT_NOT_FOUND')
    const count = before.split(oldString).length - 1
    if (count === 0) throw new FsError('cannot edit "' + target.displayPath + '": old_string was not found', 'FS_EDIT_NOT_FOUND')
    if (!edit.replaceAll && count !== 1) throw new FsError(`cannot edit "${target.displayPath}": old_string matched ${count} times`, 'FS_AMBIGUOUS_EDIT')
    const after = edit.replaceAll ? before.split(oldString).join(newString) : before.replace(oldString, newString)
    const result = await this.writeText(target, after, { kind: 'replaceIfVersion', version: info.version }, signal)
    return { version: result.version, before, after }
  }
}

export default SshFileSystem
