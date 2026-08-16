// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import type { CandidateRequest, InputTriggerCandidate, InputTriggerPick } from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import { apply, inject } from '../src/client/index.ts'

interface RegisteredSource {
  candidates: (session: { sessionId: string }, req: CandidateRequest) => Promise<readonly InputTriggerCandidate[]>
  onPick: (pick: InputTriggerPick) => { text: string }
}

function runtime() {
  let cleanup: (() => void) | undefined
  const source: { current?: RegisteredSource } = {}
  const disposer = vi.fn()
  const shellSettings = { revision: 1, value: { defaultShell: 'bash' } }
  const sessionSnapshot: { byId: Record<string, { cwd?: string } | undefined> } = {
    byId: { session: { cwd: '/workspace' } },
  }
  const ctx = {
    settingsScope: { bind: vi.fn(() => ({ getSnapshot: () => shellSettings })) },
    sessions: { list: { getSnapshot: (): typeof sessionSnapshot => sessionSnapshot } },
    inputTriggers: {
      registerSource: vi.fn((value: RegisteredSource) => {
        source.current = value
        return disposer
      }),
    },
    slots: {
      inject: vi.fn(),
      register: vi.fn(),
    },
    effect: vi.fn((callback: () => (() => void) | undefined) => {
      cleanup = callback() ?? undefined
      return disposer
    }),
  }
  apply(ctx as never)
  if (source.current === undefined || cleanup === undefined) throw new Error('test runtime did not register shell source')
  return { source: source.current, cleanup, disposer, ctx, shellSettings }
}

function request(query: string): CandidateRequest {
  return { query, position: 'leading', signal: new AbortController().signal }
}

function pick(candidate: InputTriggerCandidate): InputTriggerPick {
  return { candidate, session: { sessionId: 'session' as never }, position: 'leading', via: 'menu', span: { start: 0, end: 4, draftRev: 1 } }
}

describe('shell-bang client source', () => {
  it('declares the settings service used for completion cache invalidation', () => {
    expect(inject).toEqual(['sessions', 'inputTriggers', 'slots', 'settingsScope'])
  })

  it('fetches bounded valid rows with the active session identity', async () => {
    const { source } = runtime()
    const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({
      candidates: [null, 1, { name: 'bad', description: 1 }, { name: 'echo' }, { name: 'git', description: 'command' }],
    }), { status: 200 }))
    vi.stubGlobal('fetch', fetcher)

    await expect(source.candidates({ sessionId: 'session' }, request('git e'))).resolves.toEqual([
      { name: 'echo', hint: 'git echo' }, { name: 'git', description: 'command', hint: 'git git' },
    ])
    const input = fetcher.mock.calls[0]?.[0]
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input?.url ?? ''
    expect(url).toContain('query=git+e')
    expect(url).toContain('sessionId=session')
    expect(url).not.toContain('cwd=')
  })

  it('handles unavailable and malformed host responses', async () => {
    const first = runtime()
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ candidates: 'bad' }), { status: 200 }))
    vi.stubGlobal('fetch', fetcher)
    await expect(first.source.candidates({ sessionId: 'session' }, request('x'))).resolves.toEqual([])
    await expect(first.source.candidates({ sessionId: 'session' }, request('y'))).resolves.toEqual([])

    const second = runtime()
    const noCwd = second.ctx.sessions.list.getSnapshot
    second.ctx.sessions.list.getSnapshot = () => ({ byId: {} })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ candidates: [] }), { status: 200 })))
    await expect(second.source.candidates({ sessionId: 'session' }, request('z'))).resolves.toEqual([])
    expect(noCwd).toBeDefined()
  })

  it('refreshes local answers when the session workspace changes', async () => {
    const { source, ctx } = runtime()
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ name: 'echo' }] }), { status: 200 }))
    vi.stubGlobal('fetch', fetcher)
    await source.candidates({ sessionId: 'session' }, request('e'))
    ctx.sessions.list.getSnapshot = () => ({ byId: { session: { cwd: '/other-workspace' } } })
    await source.candidates({ sessionId: 'session' }, request('ec'))
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('refreshes local answers when shell settings change', async () => {
    const { source, shellSettings } = runtime()
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ name: 'echo' }] }), { status: 200 }))
    vi.stubGlobal('fetch', fetcher)
    await source.candidates({ sessionId: 'session' }, request('e'))
    shellSettings.revision = 2
    shellSettings.value.defaultShell = 'fish'
    await source.candidates({ sessionId: 'session' }, request('ec'))
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('preserves the complete shell line when a candidate is picked', () => {
    const { source } = runtime()
    expect(source.onPick(pick({ name: 'checkout', hint: 'git checkout' }))).toEqual({ text: '!git checkout ' })
    expect(source.onPick(pick({ name: 'dir/', hint: 'cd dir/' }))).toEqual({ text: '!cd dir/' })
    expect(source.onPick(pick({ name: 'echo ' }))).toEqual({ text: '!echo ' })
  })

  it('clears the refinement cache when its effect is disposed', async () => {
    const { source, cleanup, disposer } = runtime()
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ name: 'echo' }] }), { status: 200 }))
    vi.stubGlobal('fetch', fetcher)
    await source.candidates({ sessionId: 'session' }, request('e'))
    await source.candidates({ sessionId: 'session' }, request('ec'))
    expect(fetcher).toHaveBeenCalledTimes(1)
    cleanup()
    expect(disposer).toHaveBeenCalledTimes(1)
  })
})
