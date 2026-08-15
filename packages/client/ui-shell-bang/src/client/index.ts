/**
 * Shell-mode composer plugin, browser half. Registers the `!` trigger source
 * fed by fish completions and the renderless marker that paints the composer
 * in shell mode.
 */
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls the `ctx.inputTriggers` Context merge.
import type {} from '@deepseek-ai/dsh-client-ui-input-trigger/client'
// Type-only: pulls the `conversation.input.overlay` SlotMap declaration.
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {
  CandidateRequest, ClientSessionContext, InputTriggerCandidate, InputTriggerPick, PickOutcome,
} from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import { ShellModeMarker } from './ShellMode.tsx'

export const inject = ['sessions', 'inputTriggers', 'slots']

/** Host route the shell-bang plugin registers in the web composition. */
const COMPLETIONS_PATH = '/api/shell-bang/complete'

/** Wire answer of /api/shell-bang/complete. */
interface CompletionResponse {
  candidates: readonly { name: string; description?: string }[]
}

/** Ask the host's fish completion endpoint for one query line. */
async function fetchCompletions(
  ctx: ClientContext,
  session: ClientSessionContext,
  req: CandidateRequest,
): Promise<readonly InputTriggerCandidate[]> {
  const url = new URL(COMPLETIONS_PATH, window.location.href)
  url.searchParams.set('query', req.query)
  const cwd = ctx.sessions.list.getSnapshot().byId[session.sessionId]?.cwd
  if (cwd !== undefined) url.searchParams.set('cwd', cwd)
  const response = await fetch(url, { signal: req.signal })
  if (!response.ok) return []
  const body = await response.json() as CompletionResponse
  return body.candidates.slice(0, 50)
}

/** Turn one fish completion into the replacement text for the `!…` token. */
function pickText(candidate: InputTriggerCandidate): PickOutcome {
  const suffix = candidate.name.endsWith('/') || candidate.name.endsWith(' ') ? '' : ' '
  return { text: `!${candidate.name}${suffix}` }
}

export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.inputTriggers.registerSource({
    trigger: '!',
    name: 'shell',
    candidates: (session, req) => fetchCompletions(ctx, session, req),
    onPick: (pick: InputTriggerPick) => pickText(pick.candidate),
  }), 'ui-shell-bang: fish completion source')

  ctx.slots.inject('conversation.input.overlay', () => ctx.slots.register({
    name: 'conversation.input.overlay',
    id: 'shell-mode',
    order: -10,
  }, ShellModeMarker))
}
