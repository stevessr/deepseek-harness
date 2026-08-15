/**
 * Human `!` shell commands for chat surfaces.
 *
 * A user prompt that is exactly `!<shell command>` never reaches the model as
 * text. The command runs through `ctx.shell` and its lifecycle is logged as
 * the log-only `command/run` + `command/done` pair, so web transcripts render
 * it as a command row. When the command fails, the rendered output replaces
 * the original message at the `agent/pre-step` boundary instead, so the model
 * sees the failure and can diagnose/fix it. The same runner is also
 * registered as the ordinary `/shell` slash command.
 *
 * With a `webServer` service composed (the web profile), the plugin also
 * serves `/api/shell-bang/complete`, which the browser half uses for fish
 * completions.
 * @module @deepseek-ai/dsh-shell-bang
 */
import { execFile } from 'node:child_process'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { isAbsolute } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent'
import type { UserMessage } from '@deepseek-ai/dsh-session'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { CommandId } from '@deepseek-ai/dsh-commands/brand'
import type {} from '@deepseek-ai/dsh-commands'
import type { ShellRunResult } from '@deepseek-ai/dsh-shell'
import type {} from '@deepseek-ai/dsh-shell'
import type {} from '@deepseek-ai/dsh-host-webserver'

export const name = 'shell-bang'
export const inject = ['shell', 'commands']

const PLUGIN_ID = 'shell-bang'
const COMMAND_NAME = 'shell'
const PREFIX = '!'
const EMPTY_COMMAND = `Shell command is empty. Usage: ${PREFIX}<command>`
const FISH_CANDIDATE_LIMIT = 50
const FISH_QUERY_LIMIT = 1000
const FISH_TIMEOUT_MS = 1500

/** Extract a `!` command from one user message; undefined when it is an ordinary prompt. */
function bangCommand(message: UserMessage): string | undefined {
  if (message.source.kind !== 'user') return undefined
  if (message.content.length !== 1) return undefined
  const [block] = message.content
  if (block?.type !== 'text') return undefined
  const trimmed = block.text.trim()
  if (!trimmed.startsWith(PREFIX)) return undefined
  return trimmed.slice(PREFIX.length).trim()
}

/** Render an arbitrary thrown value without trusting its string coercion. */
function errorText(value: unknown): string {
  try {
    return String(value)
  } catch {
    return '<unrenderable error>'
  }
}

/** Render one settled shell run for both the transcript row and the model. */
function renderShellResult(command: string, result: ShellRunResult): string {
  const lines = [`$ ${command}`]
  const stdout = result.stdout?.text ?? ''
  const stderr = result.stderr?.text ?? ''
  if (stdout !== '') lines.push(stdout.trimEnd())
  if (stderr !== '') lines.push(`[stderr]\n${stderr.trimEnd()}`)
  if (result.stdout?.truncated === true) lines.push('[stdout truncated]')
  if (result.stderr?.truncated === true) lines.push('[stderr truncated]')
  if (result.stdout?.spillPath !== undefined) lines.push(`[stdout spilled to ${result.stdout.spillPath}]`)
  if (result.stderr?.spillPath !== undefined) lines.push(`[stderr spilled to ${result.stderr.spillPath}]`)
  if (result.timedOut) {
    lines.push(`[timed out after ${result.timeoutMs}ms]`)
  } else if (result.aborted) {
    lines.push('[aborted]')
  } else if (result.signal !== null) {
    lines.push(`[killed by signal: ${result.signal}]`)
  } else if (result.exitCode !== 0) {
    lines.push(`[exit code: ${result.exitCode}]`)
  } else if (result.sandbox?.denied === true) {
    lines.push('[sandbox denied a file operation]')
  } else if (result.sandbox?.runnerFailed === true) {
    lines.push('[sandbox runner failed]')
  }
  if (lines.length === 1) lines.push('(no output)')
  return lines.join('\n')
}

/** Whether a settled run counts as a failure. */
function shellFailed(result: ShellRunResult): boolean {
  return result.exitCode !== 0
    || result.signal !== null
    || result.timedOut
    || result.aborted
    || result.sandbox?.denied === true
    || result.sandbox?.runnerFailed === true
}

/** One settled shell outcome shared by both command surfaces. */
interface ShellOutcome {
  failed: boolean
  text: string
}

/** Run one command in the receiving session's workspace. */
async function executeShell(ctx: Context, agent: Agent, command: string, signal: AbortSignal): Promise<ShellOutcome> {
  if (command === '') return { failed: true, text: EMPTY_COMMAND }
  try {
    const request = {
      command,
      ...(agent.session.header.cwd === undefined ? {} : { workdir: agent.session.header.cwd }),
      signal,
    }
    const spec = ctx.shell.resolve(request)
    const result = await ctx.shell.run(spec)
    return { failed: shellFailed(result), text: renderShellResult(command, result) }
  } catch (error: unknown) {
    return {
      failed: true,
      text: `$ ${command}\n[shell error: ${errorText(error instanceof Error ? error.message : error)}]`,
    }
  }
}

/** Log the durable command lifecycle pair the web transcript renders. */
function appendCommandLifecycle(agent: Agent, command: string, outcome: ShellOutcome): void {
  const commandId = CommandId(`${PLUGIN_ID}-${crypto.randomUUID()}`)
  agent.session.append('command/run', {
    commandId,
    name: COMMAND_NAME,
    args: ` ${command}`,
    source: { kind: 'user' },
  })
  agent.session.append('command/done', {
    commandId,
    kind: outcome.failed ? 'error' : 'success',
    text: outcome.text,
  })
}

/** The model-facing message produced when a `!` command fails. */
function failureForModel(command: string, output: string): UserMessage {
  return createUserMessage({
    content: [{
      type: 'text',
      text: [
        '<system-reminder>',
        'The shell command submitted with the `!` shortcut failed. Use the output below to diagnose the problem, fix it, and continue with the user’s request.',
        '',
        `Command: ${command}`,
        '',
        'Output:',
        output,
        '</system-reminder>',
      ].join('\n'),
    }],
    source: {
      kind: 'plugin',
      plugin: PLUGIN_ID,
      form: 'notice',
      summary: 'Shell command failed',
    },
  })
}

/** One fish completion row. */
interface FishCandidate {
  name: string
  description?: string
}

/** Run fish's completion machinery against one query line. */
function runFishCompletions(query: string, cwd: string | undefined): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'fish',
      ['-c', 'complete -C "$argv[1]"', '--', query],
      { cwd, timeout: FISH_TIMEOUT_MS, maxBuffer: 1024 * 1024 },
      (error, stdout) => {
        if (error !== null) {
          reject(error)
          return
        }
        resolve(stdout)
      },
    )
  })
}

/** Parse fish's tab-separated completion output. */
function parseFishCompletions(stdout: string): FishCandidate[] {
  const rows: FishCandidate[] = []
  for (const line of stdout.split('\n').slice(0, FISH_CANDIDATE_LIMIT)) {
    if (line === '') continue
    const separator = line.indexOf('\t')
    const name = (separator === -1 ? line : line.slice(0, separator)).trim()
    if (name === '') continue
    const description = separator === -1 ? undefined : line.slice(separator + 1).trim()
    rows.push(description === undefined || description === '' ? { name } : { name, description })
    if (rows.length >= FISH_CANDIDATE_LIMIT) break
  }
  return rows
}

/** Answer one /api/shell-bang/complete request. */
async function handleCompletions(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://dsh.invalid')
  const query = (url.searchParams.get('query') ?? '').slice(0, FISH_QUERY_LIMIT)
  const requestedCwd = url.searchParams.get('cwd') ?? undefined
  const cwd = requestedCwd !== undefined && isAbsolute(requestedCwd) && requestedCwd.length < 4096
    ? requestedCwd
    : undefined
  let candidates: FishCandidate[] = []
  try {
    candidates = parseFishCompletions(await runFishCompletions(query, cwd))
  } catch {
    // Fish may be missing or the query may not be completable; an empty
    // list is the useful answer, not a route failure.
    candidates = []
  }
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify({ candidates }))
}

/** Register the optional web completion endpoint when a web server is composed. */
function registerCompletionRoute(ctx: Context): void {
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: '/api/shell-bang/complete',
      handler: handleCompletions,
    }), 'shell-bang: fish completion route')
  })
}

export function apply(ctx: Context): void {
  // `!` prompt interception. Delegating to `next()` first keeps every other
  // pre-step contribution (workspace instructions, catalogs, runtime context).
  ctx.on('agent/pre-step', async ({ agent, signal }, next): Promise<PreStepDecision> => {
    const decision = await next()
    if (decision.kind !== 'enter') return decision

    let intercepted = false
    const replacements = new Map<UserMessage['id'], UserMessage>()
    for (const message of decision.messages) {
      const command = bangCommand(message)
      if (command === undefined) continue
      intercepted = true
      const outcome = await executeShell(ctx, agent, command, signal)
      appendCommandLifecycle(agent, command, outcome)
      if (outcome.failed) replacements.set(message.id, failureForModel(command, outcome.text))
    }
    if (!intercepted) return decision
    if (signal.aborted) signal.throwIfAborted()

    let hasModelInput = false
    const kept: UserMessage[] = []
    for (const message of decision.messages) {
      const command = bangCommand(message)
      if (command === undefined) {
        kept.push(message)
        if (message.source.kind === 'user') hasModelInput = true
      } else {
        const replacement = replacements.get(message.id)
        if (replacement !== undefined) {
          kept.push(replacement)
          hasModelInput = true
        }
      }
      // Successful bang commands are consumed: no model turn for them.
    }
    // A sole successful `!` command must not open a model step. `next()`
    // added runtime context and catalogs, so reject instead of entering an
    // empty-but-context-only step.
    if (!hasModelInput) return { kind: 'reject' }
    return { kind: 'enter', messages: kept }
  })

  // Ordinary slash-command surface: `/shell <command>`. The transcript row is
  // produced by the command registry itself; failures additionally wake the
  // model with the same diagnostic message as the `!` path.
  ctx.commands.register({
    name: COMMAND_NAME,
    description: 'Run a shell command in this session (alias: !<command>)',
    input: { hint: '<command>' },
    handler: async ({ agent, rawInput, signal }) => {
      const command = rawInput.trim()
      const outcome = await executeShell(ctx, agent, command, signal)
      if (outcome.failed) agent.followup(failureForModel(command, outcome.text))
      return { kind: outcome.failed ? 'error' : 'success', text: outcome.text }
    },
  })

  registerCompletionRoute(ctx)
}
