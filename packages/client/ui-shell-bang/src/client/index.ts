/**
 * Shell-mode composer plugin, browser half. Registers the `!` trigger source
 * fed by the selected shell's completions and the renderless marker that paints the composer
 * in shell mode.
 */
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls the `ctx.settingsScope` Context merge.
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
// Type-only: pulls the `ctx.inputTriggers` Context merge.
import type {} from '@deepseek-ai/dsh-client-ui-input-trigger/client'
// Type-only: pulls the `conversation.input.overlay` SlotMap declaration.
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {
  CandidateRequest, ClientSessionContext, InputTriggerCandidate, InputTriggerPick, PickOutcome,
} from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import { ShellModeMarker } from './ShellMode.tsx'
import { completeWithCache } from './completion-cache.ts'
import type { CompletionCacheEntry } from './completion-cache.ts'

/** Services used by the trigger source and its settings-backed cache key. */
export const inject = ['sessions', 'inputTriggers', 'slots', 'settingsScope']

/** Host route the shell-bang plugin registers in the web composition. */
const COMPLETIONS_PATH = '/api/shell-bang/complete'
const COMPLETION_CANDIDATE_LIMIT = 200

/** Wire answer of /api/shell-bang/complete. */
interface CompletionResponse {
  readonly candidates?: unknown
}

/** Session list projection needed to carry the active workspace to completion. */
interface SessionDirectory {
  getSnapshot(): { byId: Record<string, { cwd?: string } | undefined> }
}

interface ShellSettings {
  defaultShell?: string
}

/** Validate one untrusted completion row received over HTTP. */
function isCompletionCandidate(value: unknown): value is InputTriggerCandidate {
  if (typeof value !== 'object' || value === null) return false
  const row = value as Record<string, unknown>
  return typeof row.name === 'string'
    && (row.description === undefined || typeof row.description === 'string')
}

/** Read the current session cwd used to distinguish cached workspace answers. */
function sessionCwd(ctx: ClientContext, session: ClientSessionContext): string | undefined {
  return (ctx.sessions as unknown as { list: SessionDirectory }).list.getSnapshot().byId[session.sessionId]?.cwd
}

/** Ask the host's selected-shell completion endpoint for one query line. */
async function fetchCompletions(
  session: ClientSessionContext,
  req: CandidateRequest,
): Promise<readonly InputTriggerCandidate[]> {
  const url = new URL(COMPLETIONS_PATH, window.location.href)
  url.searchParams.set('query', req.query)
  url.searchParams.set('sessionId', session.sessionId)
  const response = await fetch(url, { signal: req.signal })
  if (!response.ok) return []
  const body = await response.json() as CompletionResponse
  if (!Array.isArray(body.candidates)) return []
  return body.candidates.filter(isCompletionCandidate).slice(0, COMPLETION_CANDIDATE_LIMIT)
}

/** Turn one shell completion into the replacement text for the `!…` token. */
function pickText(candidate: InputTriggerCandidate): PickOutcome {
  const text = candidate.hint ?? candidate.name
  const suffix = text.endsWith('/') || text.endsWith(' ') ? '' : ' '
  return { text: `!${text}${suffix}` }
}

export function apply(ctx: ClientContext): void {
  const cache = new Map<string, CompletionCacheEntry>()
  const shellSettings = ctx.settingsScope.bind<ShellSettings>({ namespace: 'shell' })
  ctx.effect(() => {
    const dispose = ctx.inputTriggers.registerSource({
      trigger: '!',
      name: 'shell',
      candidates: (session, req) => {
        const settings = shellSettings.getSnapshot()
        const cacheKey = JSON.stringify([
          session.sessionId,
          sessionCwd(ctx, session) ?? null,
          settings.revision ?? null,
          settings.value?.defaultShell ?? null,
        ])
        return completeWithCache(cache, cacheKey, req, request => fetchCompletions(session, request))
      },
      onPick: (pick: InputTriggerPick) => pickText(pick.candidate),
    })
    return () => {
      cache.clear()
      dispose()
    }
  }, 'ui-shell-bang: shell completion source')

  ctx.slots.inject('conversation.input.overlay', () => ctx.slots.register({
    name: 'conversation.input.overlay',
    id: 'shell-mode',
    order: -10,
  }, ShellModeMarker))
}
