import type { ShellExecution, ShellSyntax } from '@deepseek-ai/dsh-shell'

/** Built-in shell execution objects offered by the local provider. */
export const BUILTIN_SHELL_EXECUTIONS: readonly ShellExecution[] = Object.freeze([
  { id: 'bash', path: 'bash', syntax: 'bash' },
  { id: 'dash', path: 'dash', syntax: 'dash' },
  { id: 'zsh', path: 'zsh', syntax: 'zsh' },
  { id: 'fish', path: 'fish', syntax: 'fish' },
  { id: 'ash', path: 'ash', syntax: 'ash' },
])

/** One configured custom executable and the grammar used for completion. */
export interface ShellPathConfig {
  /** Stable execution id and executable path. */
  path: string
  /** Grammar adapter selected for this executable. */
  syntax: ShellSyntax
}

/**
 * Merge user-added paths with built-ins, replacing a built-in with the same id/path.
 * @param paths - Custom executable paths and their explicit grammar adapters.
 * @returns The merged execution roster.
 */
export function shellExecutions(paths: readonly ShellPathConfig[]): readonly ShellExecution[] {
  const merged = new Map<string, ShellExecution>(BUILTIN_SHELL_EXECUTIONS.map(item => [item.id, item]))
  for (const { path, syntax } of paths) {
    const execution: ShellExecution = { id: path, path, syntax }
    merged.set(execution.id, execution)
  }
  return [...merged.values()]
}

/**
 * Return the incomplete token after the last shell whitespace boundary.
 * @param query - Complete shell command line.
 * @returns The token after the final whitespace boundary.
 */
export function completionToken(query: string): string {
  const match = query.match(/(?:^|\s)(\S*)$/u)
  return match?.[1] ?? ''
}

/**
 * Normalize one shell completion stream into bounded unique rows.
 * @param stdout - Newline-delimited completion output.
 * @param limit - Maximum number of rows to retain.
 * @returns Unique completion rows in stream order.
 */
export function parseCompletionLines(stdout: string, limit: number): readonly { name: string }[] {
  const names = new Set<string>()
  for (const line of stdout.split(/\r?\n/u)) {
    const name = line.split('\t', 1)[0]?.trim() ?? ''
    if (name !== '') names.add(name)
    if (names.size >= limit) break
  }
  return [...names].map(name => ({ name }))
}

/**
 * Parse fish's tab-separated rows while retaining its grammar descriptions.
 * @param stdout - Fish completion output.
 * @param limit - Maximum number of rows to retain.
 * @returns Unique completion rows in stream order.
 */
export function parseFishCompletionLines(stdout: string, limit: number): readonly { name: string; description?: string }[] {
  const rows: { name: string; description?: string }[] = []
  const names = new Set<string>()
  for (const line of stdout.split(/\r?\n/u)) {
    if (line === '') continue
    const separator = line.indexOf('\t')
    const name = (separator === -1 ? line : line.slice(0, separator)).trim()
    if (name === '' || names.has(name)) continue
    names.add(name)
    const description = separator === -1 ? undefined : line.slice(separator + 1).trim()
    rows.push(description === undefined || description === '' ? { name } : { name, description })
    if (rows.length >= limit) break
  }
  return rows
}
