import { describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import type { SettingsScope, SettingsScopeSnapshot } from '@deepseek-ai/dsh-client-runtime/client'
import type { RetryPolicyConfig } from '@deepseek-ai/dsh-llm'
import { RetryCardController, type RetrySettings } from '../src/client/retry-card-controller.ts'

function makeScope(
  value: RetrySettings | undefined,
  options: { base?: unknown; user?: unknown; writable?: boolean } = {},
): {
  scope: SettingsScope<RetrySettings>
  publish: (next: Partial<SettingsScopeSnapshot<RetrySettings>>) => void
  set: Mock<(field: string, next: unknown) => Promise<void>>
  unset: Mock<(field: string) => Promise<void>>
} {
  let snapshot: SettingsScopeSnapshot<RetrySettings> = {
    status: 'ready',
    value,
    base: options.base,
    user: options.user,
    revision: 1,
    writable: options.writable ?? true,
    mode: 'host',
  }
  const listeners = new Set<() => void>()
  const publish = (next: Partial<SettingsScopeSnapshot<RetrySettings>>): void => {
    snapshot = { ...snapshot, ...next }
    for (const listener of listeners) listener()
  }
  const set = vi.fn(async (field: string, next: unknown) => {
    if (field !== 'retryPolicy') throw new Error(`unexpected field ${field}`)
    publish({
      value: { retryPolicy: next as RetryPolicyConfig },
      user: { retryPolicy: next },
      revision: snapshot.revision === undefined ? undefined : snapshot.revision + 1,
    })
  })
  const unset = vi.fn(async (field: string) => {
    if (field !== 'retryPolicy') throw new Error(`unexpected field ${field}`)
    publish({ value: {}, user: {}, revision: snapshot.revision === undefined ? undefined : snapshot.revision + 1 })
  })
  const scope = {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set,
    unset,
  } as SettingsScope<RetrySettings>
  return { scope, publish, set, unset }
}

const POLICY: RetryPolicyConfig = {
  mode: 'normal',
  maxRetries: 2,
  retryableCodes: ['SERVER'],
  backoff: { initialDelayMs: 500, maxDelayMs: 10_000, jitterRatio: 0.1 },
}

async function settle(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}
describe('RetryCardController', () => {
  it('stages edits, exposes reset values, and discards without writing', () => {
    const { scope, set, unset } = makeScope({ retryPolicy: POLICY }, { base: { retryPolicy: { ...POLICY, maxRetries: 1 } }, user: {} })
    const face = new RetryCardController(scope).inject()

    expect(face.hooks.retryCard.getSnapshot().maxRetries).toMatchObject({ text: '2', overridden: false })
    face.edit('maxRetries', '4')
    expect(face.hooks.retryCard.getSnapshot()).toMatchObject({ dirty: true, maxRetries: { text: '4', overridden: true } })
    expect(set).not.toHaveBeenCalled()

    face.resetField('maxRetries')
    expect(face.hooks.retryCard.getSnapshot()).toMatchObject({ maxRetries: { text: '1', overridden: false } })
    face.discard()
    expect(face.hooks.retryCard.getSnapshot()).toMatchObject({ dirty: false, maxRetries: { text: '2', overridden: false } })
    expect(set).not.toHaveBeenCalled()
    expect(unset).not.toHaveBeenCalled()
  })

  it('blocks invalid drafts and respects read-only snapshots', async () => {
    const writable = makeScope({ retryPolicy: POLICY })
    const writableFace = new RetryCardController(writable.scope).inject()
    writableFace.edit('jitterRatio', '2')
    writableFace.save()
    await settle()
    expect(writableFace.hooks.retryCard.getSnapshot()).toMatchObject({ invalid: true, saving: false })
    expect(writable.set).not.toHaveBeenCalled()

    const readOnly = makeScope({ retryPolicy: POLICY }, { writable: false })
    const readOnlyFace = new RetryCardController(readOnly.scope).inject()
    readOnlyFace.edit('mode', 'always')
    readOnlyFace.save()
    await settle()
    expect(readOnlyFace.hooks.retryCard.getSnapshot()).toMatchObject({ dirty: true, writable: false })
    expect(readOnly.set).not.toHaveBeenCalled()
  })

  it('rejects fractional counts and invalid cross-field backoff ranges', async () => {
    const count = makeScope({ retryPolicy: POLICY })
    const countFace = new RetryCardController(count.scope).inject()
    countFace.edit('maxRetries', '1.5')
    expect(countFace.hooks.retryCard.getSnapshot().invalid).toBe(true)
    countFace.save()
    await settle()
    expect(count.set).not.toHaveBeenCalled()

    const backoff = makeScope({ retryPolicy: POLICY })
    const backoffFace = new RetryCardController(backoff.scope).inject()
    backoffFace.edit('initialDelayMs', '20000')
    backoffFace.edit('maxDelayMs', '10000')
    expect(backoffFace.hooks.retryCard.getSnapshot().invalid).toBe(true)
    backoffFace.save()
    await settle()
    expect(backoff.set).not.toHaveBeenCalled()
  })

  it('writes a staged policy and clears the whole fallback when mode is emptied', async () => {
    const success = makeScope({ retryPolicy: POLICY })
    const face = new RetryCardController(success.scope).inject()
    face.edit('maxRetries', '4')
    face.save()
    await vi.waitFor(() => { expect(success.set).toHaveBeenCalledOnce() })
    expect(success.set).toHaveBeenCalledWith('retryPolicy', expect.objectContaining({ mode: 'normal', maxRetries: 4 }))
    expect(face.hooks.retryCard.getSnapshot()).toMatchObject({ dirty: false, failed: false, maxRetries: { text: '4' } })

    face.edit('mode', '')
    face.save()
    await vi.waitFor(() => { expect(success.unset).toHaveBeenCalledOnce() })
    expect(face.hooks.retryCard.getSnapshot()).toMatchObject({ dirty: false, failed: false })
  })

  it('reports save failures and refreshes from settings invalidation', async () => {
    const failure = makeScope({ retryPolicy: POLICY })
    failure.set.mockRejectedValueOnce(new Error('offline'))
    const failedFace = new RetryCardController(failure.scope).inject()
    failedFace.edit('mode', 'always')
    failedFace.save()
    await vi.waitFor(() => { expect(failedFace.hooks.retryCard.getSnapshot().failed).toBe(true) })

    const refreshed = makeScope({ retryPolicy: POLICY })
    const refreshedFace = new RetryCardController(refreshed.scope).inject()
    refreshed.publish({ value: { retryPolicy: { ...POLICY, maxRetries: 7 } } })
    expect(refreshedFace.hooks.retryCard.getSnapshot().maxRetries.text).toBe('7')
  })
})
